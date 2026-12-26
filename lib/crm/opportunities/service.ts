import { prismadb } from "@/lib/prisma";
import { emailTranslator } from "@/lib/email-i18n";
import type { AuthzUser } from "@/lib/authz/session";
import { AuthorizationError } from "@/lib/authz/errors";
import {
  assertCanWriteAccount,
  assertCanWriteContact,
  assertCanWriteOpportunity,
  DELETED_ROW,
  assertCanReadCampaign,
  PARTNER_EDIT,
} from "@/lib/authz/scopes/crm";
import { assertAssignableUser } from "@/lib/authz/assignable-user";
import { writeAuditLog, diffObjects } from "@/lib/audit-log";
import { inngest } from "@/inngest/client";
import sendEmail from "@/lib/sendmail";
import { getSnapshotRate, getDefaultCurrency } from "@/lib/currency";
import { handleStageTransition } from "@/lib/crm/stage-transition";
import { qualifiedEntryBlockReason } from "@/lib/crm/approval-gate";
import { afterCommit, dbOf, type AccountsReader, type ContactsReader, type CrmTx } from "@/lib/crm/transaction";
import {
  OpportunityError,
  type OpportunityCreateInput,
  type OpportunityInput,
} from "./types";

// Opportunity writes for every caller: server actions and MCP tools. Permission
// checks, the approval gate, the audit log, crm/opportunity.saved and the assignee
// email live here; revalidatePath stays in the actions. There is no
// crm/opportunity.deleted: no listener needs it (reads filter deletedAt, and the
// embedding row is kept so a restore needs no re-embed). The quote approval flow
// (actions/crm/opportunities/approval.ts) stays in its actions: it has no second
// caller to share it with.

async function guard(check: () => Promise<void>) {
  try { await check(); } catch (e) { if (e instanceof AuthorizationError) throw new OpportunityError("forbidden"); throw e; }
}

// Linking to a soft-deleted account or contact is refused like an out-of-scope one,
// so the answer does not tell a deleted row from a foreign one. `db` lets a transaction link the rows it has just created.
async function assertLinkableAccount(user: AuthzUser, accountId: string, ...db: [AccountsReader?]) {
  const row = await (db[0] ?? prismadb).crm_Accounts.findFirst({ where: { id: accountId, deletedAt: null }, select: { id: true } });
  if (!row) throw new OpportunityError("forbidden");
  await guard(() => assertCanWriteAccount(user, accountId, PARTNER_EDIT, ...db));
}

async function assertLinkableContact(user: AuthzUser, contactId: string, ...db: [ContactsReader?]) {
  const row = await (db[0] ?? prismadb).crm_Contacts.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true } });
  if (!row) throw new OpportunityError("forbidden");
  await guard(() => assertCanWriteContact(user, contactId, PARTNER_EDIT, ...db));
}

// Stages and types are rows in admin-managed lookup tables. A wrong id is notFound, not an FK error.
async function assertOpportunityOptions(input: OpportunityInput, tx?: CrmTx) {
  if (input.sales_stage && !(await dbOf(tx).crm_Opportunities_Sales_Stages.findUnique({ where: { id: input.sales_stage } })))
    throw new OpportunityError("notFound", "Sales stage");
  if (input.type && !(await dbOf(tx).crm_Opportunities_Type.findUnique({ where: { id: input.type } })))
    throw new OpportunityError("notFound", "Opportunity type");
}

// Spec §3.5: a deal enters a "qualified" stage only with an approved quote.
async function assertStageAllowed(fromStage: string | null, toStage: string | null | undefined, approvalStatus: string, tx?: CrmTx) {
  const reason = await qualifiedEntryBlockReason({ fromStage, toStage: toStage ?? null, approvalStatus }, dbOf(tx));
  if (reason) throw new OpportunityError("blocked", reason);
}

// The exchange rate to the default currency at save time, when a currency is set.
async function snapshotRate(currency: string | null | undefined) {
  if (!currency) return {};
  const rate = await getSnapshotRate(currency, await getDefaultCurrency());
  return rate ? { snapshot_rate: parseFloat(rate.toString()) } : {};
}

async function notifyAssignee(opportunity: { id: string; name: string | null }, assigneeId: string) {
  const recipient = await prismadb.users.findFirst({ where: { id: assigneeId } });
  if (!recipient?.email) return;
  const name = opportunity.name ?? "";
  const url = `${process.env.NEXT_PUBLIC_APP_URL}/crm/opportunities/${opportunity.id}`;
  const { t } = emailTranslator(recipient.userLanguage);
  await sendEmail({
    from: process.env.EMAIL_FROM as string,
    to: recipient.email,
    subject: t("assigned.opportunity.subject", { name }),
    text: t("assigned.opportunity.text", { name, url }),
  });
}

function emitSaved(opportunityId: string) {
  void inngest.send({ name: "crm/opportunity.saved", data: { record_id: opportunityId } });
}

// Decimal and BigInt columns, as the audit diff stores them.
const plain = (obj: unknown) =>
  JSON.parse(JSON.stringify(obj, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/**
 * Unassigned input goes to the caller. A partner always assigns to himself and must link one of his
 * accounts; a linked contact must be his too. A new deal has no approved quote, so it cannot start in a
 * qualified stage. With `tx` the row is written in that transaction and the stage event, the mail, the audit
 * row and crm/opportunity.saved wait for its commit. The checks read through it too: a second connection for each
 * open transaction would use up the pool.
 */
export async function createOpportunity(user: AuthzUser, input: OpportunityCreateInput, tx?: CrmTx) {
  const partner = user.role === "partner";
  if (partner && !input.account) throw new OpportunityError("forbidden");
  const db: [CrmTx["db"]?] = tx ? [tx.db] : [];
  if (input.account) await assertLinkableAccount(user, input.account, ...db);
  if (input.contact) await assertLinkableContact(user, input.contact, ...db);
  if (input.campaign) { const campaign = input.campaign; await guard(() => assertCanReadCampaign(user, campaign)); }
  const assignee = partner ? user.id : input.assigned_to || user.id;
  if (assignee !== user.id) await guard(() => assertAssignableUser(user, assignee, ...db));
  await assertOpportunityOptions(input, tx);
  await assertStageAllowed(null, input.sales_stage, "NONE", tx);
  const opportunity = await dbOf(tx).crm_Opportunities.create({
    data: {
      ...input,
      ...(await snapshotRate(input.currency)),
      assigned_to: assignee,
      createdBy: user.id,
      updatedBy: user.id,
      last_activity_by: user.id,
      stage_entered_at: new Date(),
      status: "ACTIVE",
    },
  });
  await afterCommit(tx, async () => {
    await handleStageTransition({ opportunityId: opportunity.id, fromStage: null, toStage: opportunity.sales_stage ?? null });
  });
  await afterCommit(tx, async () => {
    if (assignee !== user.id) await notifyAssignee(opportunity, assignee);
    await writeAuditLog({ entityType: "opportunity", entityId: opportunity.id, action: "created", changes: null, userId: user.id });
    emitSaved(opportunity.id);
  });
  return opportunity;
}

/**
 * A new account, contact or campaign link is checked as in createOpportunity; re-sending the stored one (the
 * form sends every field on every save) and unlinking are not. A partner never changes the assignee or
 * unlinks the account, and every contact he sends is checked. Only a new assignee other than the caller is
 * checked and mailed.
 */
export async function updateOpportunity(user: AuthzUser, id: string, input: OpportunityInput) {
  await guard(() => assertCanWriteOpportunity(user, id, PARTNER_EDIT));
  const before = await prismadb.crm_Opportunities.findUnique({ where: { id, deletedAt: null } });
  const partner = user.role === "partner";
  const data = partner ? { ...input, assigned_to: undefined, account: input.account || undefined } : input;
  const { account, contact, campaign, assigned_to } = data;
  if (account && account !== before?.account) await assertLinkableAccount(user, account);
  if (contact && (partner || contact !== before?.contact)) await assertLinkableContact(user, contact);
  if (campaign && campaign !== before?.campaign) await guard(() => assertCanReadCampaign(user, campaign));
  const newAssignee = assigned_to && assigned_to !== before?.assigned_to && assigned_to !== user.id ? assigned_to : null;
  if (newAssignee) await guard(() => assertAssignableUser(user, newAssignee));
  await assertOpportunityOptions(data);
  const fromStage = before?.sales_stage ?? null;
  await assertStageAllowed(fromStage, data.sales_stage, before?.approval_status ?? "NONE");
  const stageMoved = Boolean(data.sales_stage) && data.sales_stage !== fromStage;
  const opportunity = await prismadb.crm_Opportunities.update({
    where: { id },
    data: {
      ...data,
      ...(await snapshotRate(data.currency)),
      ...(stageMoved && { status: "ACTIVE" as const }),
      updatedBy: user.id,
    },
  });
  await handleStageTransition({ opportunityId: id, fromStage, toStage: opportunity.sales_stage ?? null });
  if (newAssignee) await notifyAssignee(opportunity, newAssignee);
  const changes = before ? diffObjects(plain(before), plain(opportunity)) : null;
  await writeAuditLog({ entityType: "opportunity", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return opportunity;
}

/**
 * Won is status CLOSED, as the reports count it, and close_date becomes the moment it was won; the audit log keeps the
 * expected date. The same permission as marking a deal lost (partners refused). Only an active deal can be won, and not
 * while its quote is waiting for approval or was rejected.
 */
export async function markOpportunityWon(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteOpportunity(user, id));
  const before = await prismadb.crm_Opportunities.findUnique({ where: { id, deletedAt: null } });
  // The conditions are in the where, so of two clicks at the same time one writes, and an approval request that arrives
  // in the meantime still stops it.
  const opportunity = await prismadb.crm_Opportunities
    .update({
      where: { id, deletedAt: null, status: "ACTIVE", approval_status: { in: ["NONE", "APPROVED"] } },
      data: { status: "CLOSED", close_date: new Date(), updatedBy: user.id },
    })
    .catch((e) => {
      if ((e as { code?: string }).code === "P2025") return null;
      throw e;
    });
  if (!opportunity) {
    const current = await prismadb.crm_Opportunities.findUnique({ where: { id, deletedAt: null }, select: { status: true } });
    // Won already: keep its date and its one audit row.
    if (current?.status === "CLOSED") return;
    if (current?.status === "ACTIVE") throw new OpportunityError("blocked", "A deal cannot be marked as won while its quote is waiting for approval or was rejected.");
    throw new OpportunityError("blocked", "Only an active deal can be marked as won.");
  }
  const changes = before ? diffObjects(plain(before), plain(opportunity)) : null;
  await writeAuditLog({ entityType: "opportunity", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
}

/** Soft delete. Partners are refused (no PARTNER_EDIT). */
export async function deleteOpportunity(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteOpportunity(user, id));
  const opportunity = await prismadb.crm_Opportunities.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: user.id } });
  await writeAuditLog({ entityType: "opportunity", entityId: id, action: "deleted", changes: null, userId: user.id });
  return opportunity;
}

// restoreOpportunity's permission, also read by the archived-record page: whoever passes may see the archived
// opportunity and restore it. Refused for a missing id and a live opportunity too.
async function assertCanRestoreOpportunity(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteOpportunity(user, id, DELETED_ROW));
  const row = await prismadb.crm_Opportunities.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row?.deletedAt) throw new OpportunityError("forbidden");
}

/** True when restoreOpportunity would let this user restore this opportunity: it is archived and in the delete's scope. */
export async function canRestoreOpportunity(user: AuthzUser, id: string): Promise<boolean> {
  try {
    await assertCanRestoreOpportunity(user, id);
    return true;
  } catch (e) {
    if (e instanceof OpportunityError) return false;
    throw e;
  }
}

/**
 * The same permission as deleteOpportunity (partners refused), and only a deleted opportunity: a missing id or a
 * live opportunity is refused and writes no audit row. DELETED_ROW lets assertCanWriteOpportunity match the deleted row.
 */
export async function restoreOpportunity(user: AuthzUser, id: string) {
  await assertCanRestoreOpportunity(user, id);
  // The where repeats the check, so the loser of two parallel restores gets the same refusal (P2025).
  const opportunity = await prismadb.crm_Opportunities
    .update({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null, deletedBy: null } })
    .catch((e) => {
      throw (e as { code?: string }).code === "P2025" ? new OpportunityError("forbidden") : e;
    });
  await writeAuditLog({ entityType: "opportunity", entityId: id, action: "restored", changes: null, userId: user.id });
  return opportunity;
}
