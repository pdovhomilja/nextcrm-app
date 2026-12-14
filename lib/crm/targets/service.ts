import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz/session";
import { SCOPED_ROLES } from "@/lib/authz/roles";
import { AuthorizationError } from "@/lib/authz/errors";
import { assertCanWriteTarget } from "@/lib/authz/scopes/crm";
import { assertTargetEditable, assertTargetRestorable, CampaignLockedError } from "@/lib/campaigns/approval-lock";
import { writeAuditLog, diffObjects } from "@/lib/audit-log";
import { inngest } from "@/inngest/client";
import { TARGET_FIELDS, TargetError, type TargetInput } from "./types";

// Target writes for every caller: server actions and MCP tools. The scope
// check, the campaign approval lock, the audit log and crm/target.saved live
// here; revalidatePath stays in the actions. Targets have no partner rule: a
// partner is refused on every write. A locked campaign throws
// CampaignLockedError, which each caller maps to its own response.

async function guard(check: () => Promise<void>) {
  try { await check(); } catch (e) { if (e instanceof AuthorizationError) throw new TargetError("forbidden"); throw e; }
}

// assertCanWriteTarget ignores deletedAt, so writes check it here. A soft-deleted target is refused like an
// out-of-scope one, so the answer does not tell a deleted row from a foreign one.
async function liveTarget(id: string) {
  const row = await prismadb.crm_Targets.findUnique({ where: { id, deletedAt: null } });
  if (!row) throw new TargetError("forbidden");
  return row;
}

// Only the columns in TargetInput, whatever else the caller sent.
function fields(input: TargetInput): TargetInput {
  const out: Record<string, unknown> = {};
  for (const key of TARGET_FIELDS) if (key in input) out[key] = input[key];
  return out as TargetInput;
}

function emitSaved(targetId: string) {
  void inngest.send({ name: "crm/target.saved", data: { record_id: targetId } });
}

/** The caller becomes the creator. A target without a last name stores "" (the form allows a company only). */
export async function createTarget(user: AuthzUser, input: TargetInput) {
  if (!SCOPED_ROLES.has(user.role)) throw new TargetError("forbidden");
  const { last_name, ...rest } = fields(input);
  const target = await prismadb.crm_Targets.create({ data: { last_name: last_name ?? "", ...rest, created_by: user.id } });
  await writeAuditLog({ entityType: "target", entityId: target.id, action: "created", changes: null, userId: user.id });
  emitSaved(target.id);
  return target;
}

/** Scope first, so the lock message never reveals a target the caller can't write. */
export async function updateTarget(user: AuthzUser, id: string, input: TargetInput) {
  await guard(() => assertCanWriteTarget(user, id));
  const before = await liveTarget(id);
  const data = fields(input);
  await assertTargetEditable(user, id, data as Record<string, unknown>);
  const target = await prismadb.crm_Targets.update({ where: { id }, data: { ...data, updatedBy: user.id } });
  const changes = diffObjects(before as Record<string, unknown>, target as Record<string, unknown>);
  await writeAuditLog({ entityType: "target", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return target;
}

/** Soft delete. No event: reads filter deletedAt. */
export async function deleteTarget(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteTarget(user, id));
  await liveTarget(id);
  const target = await prismadb.crm_Targets.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: user.id } });
  await writeAuditLog({ entityType: "target", entityId: id, action: "deleted", changes: null, userId: user.id });
  return target;
}

// restoreTarget's permission, also read by the archived-record page: whoever passes may see the archived
// target and restore it. Refused for a missing id and a live target too, and for a user while a scheduled,
// sending or paused campaign uses a list the target is in: it would get a recipient nobody approved.
async function assertCanRestoreTarget(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteTarget(user, id));
  const row = await prismadb.crm_Targets.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row?.deletedAt) throw new TargetError("forbidden");
  await assertTargetRestorable(user, id);
}

/** True when restoreTarget would let this user restore this target: it is archived, in the delete's scope and not locked. */
export async function canRestoreTarget(user: AuthzUser, id: string): Promise<boolean> {
  try {
    await assertCanRestoreTarget(user, id);
    return true;
  } catch (e) {
    if (e instanceof TargetError || e instanceof CampaignLockedError) return false;
    throw e;
  }
}

/**
 * The same permission as deleteTarget plus the campaign lock, and only a deleted target: a missing id or a live target is refused and
 * writes no audit row. assertCanWriteTarget ignores deletedAt.
 */
export async function restoreTarget(user: AuthzUser, id: string) {
  await assertCanRestoreTarget(user, id);
  // The where repeats the check, so the loser of two parallel restores gets the same refusal (P2025).
  const target = await prismadb.crm_Targets
    .update({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null, deletedBy: null } })
    .catch((e) => {
      throw (e as { code?: string }).code === "P2025" ? new TargetError("forbidden") : e;
    });
  await writeAuditLog({ entityType: "target", entityId: id, action: "restored", changes: null, userId: user.id });
  return target;
}
