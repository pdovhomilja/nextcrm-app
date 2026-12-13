import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz/session";
import { AuthorizationError } from "@/lib/authz/errors";
import { assertCanWriteAccount, assertCanWriteContract, DELETED_ROW } from "@/lib/authz/scopes/crm";
import { assertAssignableUser } from "@/lib/authz/assignable-user";
import { writeAuditLog, diffObjects } from "@/lib/audit-log";
import { inngest } from "@/inngest/client";
import { getSnapshotRate, getDefaultCurrency } from "@/lib/currency";
import {
  CONTRACT_FIELDS,
  ContractError,
  type ContractCreateInput,
  type ContractInput,
  type ContractLineItemInput,
} from "./types";

// Contract writes for every caller: server actions and MCP tools. The scope
// check (a user reaches the contracts assigned to or created by them, a manager
// or admin all of them), the account and assignee checks, the audit log and
// crm/contract.saved live here; revalidatePath stays in the actions. There is no
// crm/contract.deleted: reads filter deletedAt. Line item edits keep their own
// actions (actions/crm/contract-line-items): they have no second caller.

async function guard(check: () => Promise<void>) {
  try { await check(); } catch (e) { if (e instanceof AuthorizationError) throw new ContractError("forbidden"); throw e; }
}

// assertCanWriteContract already refuses a deleted contract; this read gives the row the audit diff needs
// and keeps the rule here. A soft-deleted contract is refused like an out-of-scope one.
async function liveContract(id: string) {
  const row = await prismadb.crm_Contracts.findUnique({ where: { id, deletedAt: null } });
  if (!row) throw new ContractError("forbidden");
  return row;
}

// Only the columns in ContractInput, whatever else the caller sent.
function fields(input: ContractInput): ContractInput {
  const out: Record<string, unknown> = {};
  for (const key of CONTRACT_FIELDS) if (key in input) out[key] = input[key];
  return out as ContractInput;
}

// The exchange rate to the default currency at save time, when a currency is set.
async function snapshotRate(currency: string | undefined) {
  if (!currency) return {};
  const rate = await getSnapshotRate(currency, await getDefaultCurrency());
  return rate ? { snapshot_rate: parseFloat(rate.toString()) } : {};
}

function emitSaved(contractId: string) {
  void inngest.send({ name: "crm/contract.saved", data: { record_id: contractId } });
}

/** Attaching the contract to an account needs write on it; an assignee must be an active user. */
export async function createContract(user: AuthzUser, input: ContractCreateInput, lineItems?: ContractLineItemInput[]) {
  const data = fields(input);
  const { account, assigned_to } = data;
  if (account) await guard(() => assertCanWriteAccount(user, account));
  if (assigned_to) await guard(() => assertAssignableUser(user, assigned_to));
  const contract = await prismadb.crm_Contracts.create({
    data: {
      v: 0,
      ...(data as ContractCreateInput),
      ...(await snapshotRate(data.currency)),
      createdBy: user.id,
      updatedBy: user.id,
      ...(lineItems?.length && { lineItems: { create: lineItems.map((li) => ({ ...li, createdBy: user.id })) } }),
    },
    include: { lineItems: true },
  });
  await writeAuditLog({ entityType: "contract", entityId: contract.id, action: "created", changes: null, userId: user.id });
  // One row per line item, as the line item actions write. The contract value stays what the caller sent.
  for (const item of contract.lineItems)
    await writeAuditLog({ entityType: "contract_line_item", entityId: item.id, action: "created", changes: null, userId: user.id });
  emitSaved(contract.id);
  return contract;
}

/** A new account or assignee is checked as in createContract; re-sending the stored one (the form sends every field) is not. */
export async function updateContract(user: AuthzUser, id: string, input: ContractInput) {
  await guard(() => assertCanWriteContract(user, id));
  const before = await liveContract(id);
  const data = fields(input);
  const { account, assigned_to } = data;
  if (account && account !== before.account) await guard(() => assertCanWriteAccount(user, account));
  if (assigned_to && assigned_to !== before.assigned_to) await guard(() => assertAssignableUser(user, assigned_to));
  const contract = await prismadb.crm_Contracts.update({
    where: { id },
    data: { ...data, ...(await snapshotRate(data.currency)), updatedBy: user.id },
  });
  const changes = diffObjects(before as Record<string, unknown>, contract as Record<string, unknown>);
  await writeAuditLog({ entityType: "contract", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return contract;
}

/** Soft delete. No event: reads filter deletedAt. */
export async function deleteContract(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteContract(user, id));
  await liveContract(id);
  const contract = await prismadb.crm_Contracts.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: user.id } });
  await writeAuditLog({ entityType: "contract", entityId: id, action: "deleted", changes: null, userId: user.id });
  return contract;
}

// restoreContract's permission, also read by the archived-record page: whoever passes may see the archived
// contract and restore it. Refused for a missing id and a live contract too.
async function assertCanRestoreContract(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteContract(user, id, DELETED_ROW));
  const row = await prismadb.crm_Contracts.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row?.deletedAt) throw new ContractError("forbidden");
}

/** True when restoreContract would let this user restore this contract: it is archived and in the delete's scope. */
export async function canRestoreContract(user: AuthzUser, id: string): Promise<boolean> {
  try {
    await assertCanRestoreContract(user, id);
    return true;
  } catch (e) {
    if (e instanceof ContractError) return false;
    throw e;
  }
}

/**
 * The same permission as deleteContract, and only a deleted contract: a missing id or a live contract is refused
 * and writes no audit row. DELETED_ROW lets assertCanWriteContract match the deleted row.
 */
export async function restoreContract(user: AuthzUser, id: string) {
  await assertCanRestoreContract(user, id);
  // The where repeats the check, so the loser of two parallel restores gets the same refusal (P2025).
  const contract = await prismadb.crm_Contracts
    .update({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null, deletedBy: null } })
    .catch((e) => {
      throw (e as { code?: string }).code === "P2025" ? new ContractError("forbidden") : e;
    });
  await writeAuditLog({ entityType: "contract", entityId: id, action: "restored", changes: null, userId: user.id });
  return contract;
}
