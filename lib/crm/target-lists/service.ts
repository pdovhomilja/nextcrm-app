import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz/session";
import { SCOPED_ROLES } from "@/lib/authz/roles";
import { AuthorizationError } from "@/lib/authz/errors";
import { assertCanWriteTargetList, DELETED_ROW, filterAuthorizedTargetIds } from "@/lib/authz/scopes/crm";
import { assertTargetListEditable, CampaignLockedError } from "@/lib/campaigns/approval-lock";
import { writeAuditLog, diffObjects } from "@/lib/audit-log";
import { inngest } from "@/inngest/client";
import { TARGET_LIST_FIELDS, TargetListError, type TargetListInput } from "./types";

// Target list writes for every caller: server actions and MCP tools. The scope
// check (admins and managers reach every list, a user the lists he created, a
// partner none), the campaign approval lock (members, delete, deactivation),
// the audit log and crm/target-list.saved live here; revalidatePath stays in
// the actions. A locked campaign throws CampaignLockedError, which each
// caller maps to its own response.

async function guard(check: () => Promise<void>) {
  try { await check(); } catch (e) { if (e instanceof AuthorizationError) throw new TargetListError("forbidden"); throw e; }
}

// assertCanWriteTargetList already requires deletedAt null; this re-read gives the row for the audit diff.
async function liveList(id: string) {
  const row = await prismadb.crm_TargetLists.findUnique({ where: { id, deletedAt: null } });
  if (!row) throw new TargetListError("forbidden");
  return row;
}

// Only the columns in TargetListInput, whatever else the caller sent.
function fields(input: TargetListInput): TargetListInput {
  const out: Record<string, unknown> = {};
  for (const key of TARGET_LIST_FIELDS) if (key in input) out[key] = input[key];
  return out as TargetListInput;
}

function emitSaved(listId: string) {
  void inngest.send({ name: "crm/target-list.saved", data: { record_id: listId } });
}

// The members of the list among `targetIds`.
async function members(listId: string, targetIds: string[]) {
  const rows = await prismadb.targetsToTargetLists.findMany({
    where: { target_list_id: listId, target_id: { in: targetIds } },
    select: { target_id: true },
  });
  return rows.map((r) => r.target_id);
}

/** The caller becomes the creator. The list is seeded only with targets the caller may reach. */
export async function createTargetList(user: AuthzUser, input: TargetListInput & { name: string }, targetIds: string[] = []) {
  if (!SCOPED_ROLES.has(user.role)) throw new TargetListError("forbidden");
  const authorized = targetIds.length > 0 ? await filterAuthorizedTargetIds(user, targetIds) : [];
  const list = await prismadb.crm_TargetLists.create({
    data: {
      ...(fields(input) as TargetListInput & { name: string }),
      created_by: user.id,
      targets: { create: authorized.map((id) => ({ target_id: id })) },
    },
  });
  await writeAuditLog({ entityType: "target_list", entityId: list.id, action: "created", changes: null, userId: user.id });
  emitSaved(list.id);
  return list;
}

/** Deactivating takes the campaign approval lock, after the scope check; other edits don't. */
export async function updateTargetList(user: AuthzUser, id: string, input: TargetListInput) {
  await guard(() => assertCanWriteTargetList(user, id));
  const before = await liveList(id);
  if (input.status === false && before.status !== false) await assertTargetListEditable(user, id);
  const list = await prismadb.crm_TargetLists.update({ where: { id }, data: fields(input) });
  const changes = diffObjects(before as Record<string, unknown>, list as Record<string, unknown>);
  await writeAuditLog({ entityType: "target_list", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return list;
}

/** Soft delete. No event: reads filter deletedAt. Scope first, then the lock, as for members. */
export async function deleteTargetList(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteTargetList(user, id));
  await assertTargetListEditable(user, id);
  const list = await prismadb.crm_TargetLists.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: user.id } });
  await writeAuditLog({ entityType: "target_list", entityId: id, action: "deleted", changes: null, userId: user.id });
  return list;
}

/**
 * Links the targets the caller may reach; ids he can't reach are dropped, not refused. Scope first, so
 * the lock message never reveals a list the caller can't write. Returns the rows added and the reachable ids.
 */
export async function addTargetsToList(user: AuthzUser, listId: string, targetIds: string[]) {
  await guard(() => assertCanWriteTargetList(user, listId));
  await assertTargetListEditable(user, listId);
  const authorized = await filterAuthorizedTargetIds(user, targetIds);
  // Returns only the rows this call inserted, so a concurrent add of the same id is not audited twice.
  const inserted = await prismadb.targetsToTargetLists.createManyAndReturn({
    data: authorized.map((id) => ({ target_id: id, target_list_id: listId })),
    skipDuplicates: true,
    select: { target_id: true },
  });
  const fresh = inserted.map((r) => r.target_id);
  const count = fresh.length;
  if (count > 0) {
    await writeAuditLog({
      entityType: "target_list", entityId: listId, action: "relation_added", userId: user.id,
      changes: [{ field: "targets", old: null, new: fresh }],
    });
    emitSaved(listId);
  }
  return { count, targetIds: authorized };
}

/** Unlinks the members among `targetIds`; other ids are ignored. Returns the rows removed. */
export async function removeTargetsFromList(user: AuthzUser, listId: string, targetIds: string[]) {
  await guard(() => assertCanWriteTargetList(user, listId));
  await assertTargetListEditable(user, listId);
  const removed = await members(listId, targetIds);
  if (removed.length === 0) return { count: 0 };
  const { count } = await prismadb.targetsToTargetLists.deleteMany({
    where: { target_list_id: listId, target_id: { in: removed } },
  });
  await writeAuditLog({
    entityType: "target_list", entityId: listId, action: "relation_removed", userId: user.id,
    changes: [{ field: "targets", old: removed, new: null }],
  });
  emitSaved(listId);
  return { count };
}

// restoreTargetList's permission, also read by the archived-record page: whoever passes may see the archived
// target list and restore it. Refused for a missing id and a live target list too.
async function assertCanRestoreTargetList(user: AuthzUser, id: string) {
  await guard(() => assertCanWriteTargetList(user, id, DELETED_ROW));
  await assertTargetListEditable(user, id);
  const row = await prismadb.crm_TargetLists.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row?.deletedAt) throw new TargetListError("forbidden");
}

/** True when restoreTargetList would let this user restore this target list: it is archived and in the delete's scope. */
export async function canRestoreTargetList(user: AuthzUser, id: string): Promise<boolean> {
  try {
    await assertCanRestoreTargetList(user, id);
    return true;
  } catch (e) {
    if (e instanceof TargetListError || e instanceof CampaignLockedError) return false;
    throw e;
  }
}

/**
 * The same permission as deleteTargetList, scope then the campaign lock (a restored list changes what a locked
 * campaign sends), and only a deleted list: a missing id or a live list is refused and writes no audit row.
 */
export async function restoreTargetList(user: AuthzUser, id: string) {
  await assertCanRestoreTargetList(user, id);
  // The where repeats the check, so the loser of two parallel restores gets the same refusal (P2025).
  const list = await prismadb.crm_TargetLists
    .update({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null, deletedBy: null } })
    .catch((e) => {
      throw (e as { code?: string }).code === "P2025" ? new TargetListError("forbidden") : e;
    });
  await writeAuditLog({ entityType: "target_list", entityId: id, action: "restored", changes: null, userId: user.id });
  return list;
}
