// The server action and the MCP tool are two doors to the same target list
// service, so each operation must pass the same scope rule and leave the same
// side effects: audit row and Inngest event. Prisma and Inngest are mocked; the
// authz checks, the approval lock, the diff and the service run for real.

jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({
  ...jest.requireActual("@/lib/audit-log"),
  writeAuditLog: jest.fn(async () => undefined),
}));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    crm_campaigns: { count: jest.fn() },
    crm_Targets: { findMany: jest.fn() },
    crm_TargetLists: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
    targetsToTargetLists: { findMany: jest.fn(), createManyAndReturn: jest.fn(), deleteMany: jest.fn() },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
import { createTargetList } from "@/actions/crm/target-lists/create-target-list";
import { updateTargetList } from "@/actions/crm/target-lists/update-target-list";
import { deleteTargetList } from "@/actions/crm/target-lists/delete-target-list";
import { addTargetsToList } from "@/actions/crm/target-lists/add-targets-to-list";
import { removeTargetFromList } from "@/actions/crm/target-lists/remove-target-from-list";
import { crmTargetListTools } from "@/lib/mcp/tools/crm-target-lists";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const OWNER = { id: "11111111-1111-4111-8111-111111111111", role: "user" as const };
const STRANGER = { id: "44444444-4444-4444-8444-444444444444", role: "user" as const };
const BOSS = { id: "55555555-5555-4555-8555-555555555555", role: "manager" as const };
const ADMIN = { id: "66666666-6666-4666-8666-666666666666", role: "admin" as const };
const LIST = "22222222-2222-4222-8222-222222222222";
const TGT = "33333333-3333-4333-8333-333333333333";
const STORED = {
  id: LIST, name: "List", description: null, status: true, created_by: OWNER.id,
  deletedAt: null as Date | null, deletedBy: null,
};
const SAVED = { name: "crm/target-list.saved", data: { record_id: LIST } };

const defined = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));

type Caller = { id: string; role: "user" | "manager" | "admin" };

const mcp = (name: string, args: unknown, user: Caller = OWNER) => {
  const tool = crmTargetListTools.find((t) => t.name === name)!;
  return (tool.handler as any)(tool.schema.parse(args), user.id, user);
};

function signIn(user: Caller) {
  (getSession as jest.Mock).mockResolvedValue({ user: { id: user.id } });
  db.users.findUnique.mockResolvedValue({ id: user.id, role: user.role });
}

// A small evaluator for the `where` shapes the list scope builds (equality only).
type Row = Record<string, unknown>;
let stored: Row = {};
let memberIds: string[] = [];
const matches = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => (row[k] ?? null) === v);

function sideEffects() {
  return {
    audit: (writeAuditLog as jest.Mock).mock.calls.map(([p]) => p),
    events: (inngest.send as jest.Mock).mock.calls.map(([e]) => e),
  };
}
const writes = () =>
  [db.crm_TargetLists.create, db.crm_TargetLists.update, db.targetsToTargetLists.createManyAndReturn, db.targetsToTargetLists.deleteMany]
    .flatMap((m) => m.mock.calls.map(([a]) => a.data ?? a.where));

beforeEach(() => {
  jest.clearAllMocks();
  signIn(OWNER);
  stored = { ...STORED };
  memberIds = [];
  db.crm_campaigns.count.mockResolvedValue(0);
  db.crm_Targets.findMany.mockImplementation(async () => [{ id: TGT }]);
  db.crm_TargetLists.findFirst.mockImplementation(async ({ where }) => (matches(stored, where) ? stored : null));
  db.crm_TargetLists.findUnique.mockImplementation(async ({ where }) => (matches(stored, where) ? stored : null));
  db.crm_TargetLists.create.mockImplementation(async ({ data }) => ({ ...STORED, ...defined(data), id: LIST }));
  db.crm_TargetLists.update.mockImplementation(async ({ data }) => ({ ...stored, ...defined(data) }));
  db.targetsToTargetLists.findMany.mockImplementation(async () => memberIds.map((target_id) => ({ target_id })));
  db.targetsToTargetLists.createManyAndReturn.mockImplementation(async ({ data }) => data.map(({ target_id }: { target_id: string }) => ({ target_id })));
  db.targetsToTargetLists.deleteMany.mockImplementation(async () => ({ count: memberIds.length }));
});

async function both(viaAction: () => Promise<unknown>, viaMcp: () => Promise<unknown>) {
  const action = await viaAction();
  expect(action).not.toHaveProperty("error");
  const fromAction = sideEffects();
  const actionWrite = writes();
  jest.clearAllMocks();
  await viaMcp();
  return { fromAction, fromMcp: sideEffects(), actionWrite, mcpWrite: writes() };
}

it("create: same row, one audit row and crm/target-list.saved", async () => {
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => createTargetList({ name: "List", description: "d" }),
    () => mcp("crm_create_target_list", { name: "List", description: "d" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "target_list", entityId: LIST, action: "created", changes: null, userId: OWNER.id }],
    events: [SAVED],
  });
  expect(mcpWrite).toEqual(actionWrite);
});

it("update: audit diff and crm/target-list.saved", async () => {
  const { fromAction, fromMcp } = await both(
    () => updateTargetList({ id: LIST, name: "New" }),
    () => mcp("crm_update_target_list", { id: LIST, name: "New" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{
      entityType: "target_list", entityId: LIST, action: "updated", userId: OWNER.id,
      changes: [{ field: "name", old: "List", new: "New" }],
    }],
    events: [SAVED],
  });
});

it("delete: one audit row, no event", async () => {
  const { fromAction, fromMcp } = await both(
    () => deleteTargetList(LIST),
    () => mcp("crm_delete_target_list", { id: LIST }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "target_list", entityId: LIST, action: "deleted", changes: null, userId: OWNER.id }],
    events: [],
  });
});

it("add and remove a member: same audit row and crm/target-list.saved", async () => {
  const added = await both(
    () => addTargetsToList(LIST, [TGT]),
    () => mcp("crm_add_to_target_list", { target_list_id: LIST, target_ids: [TGT] }),
  );
  expect(added.fromMcp).toEqual(added.fromAction);
  expect(added.fromAction).toEqual({
    audit: [{
      entityType: "target_list", entityId: LIST, action: "relation_added", userId: OWNER.id,
      changes: [{ field: "targets", old: null, new: [TGT] }],
    }],
    events: [SAVED],
  });
  expect(added.mcpWrite).toEqual(added.actionWrite);

  memberIds = [TGT];
  jest.clearAllMocks();
  const removed = await both(
    () => removeTargetFromList(LIST, TGT),
    () => mcp("crm_remove_from_target_list", { target_list_id: LIST, target_ids: [TGT] }),
  );
  expect(removed.fromMcp).toEqual(removed.fromAction);
  expect(removed.fromAction).toEqual({
    audit: [{
      entityType: "target_list", entityId: LIST, action: "relation_removed", userId: OWNER.id,
      changes: [{ field: "targets", old: [TGT], new: null }],
    }],
    events: [SAVED],
  });
});

it("a manager reaches a list someone else created on both paths, reads included", async () => {
  signIn(BOSS);
  const { fromAction, fromMcp } = await both(
    () => updateTargetList({ id: LIST, name: "Boss" }),
    () => mcp("crm_update_target_list", { id: LIST, name: "Boss" }, BOSS),
  );
  expect(fromMcp.audit).toHaveLength(1);
  expect(fromMcp).toEqual(fromAction);
  await expect(mcp("crm_get_target_list", { id: LIST }, BOSS)).resolves.toBeDefined();
});

it("a user outside the scope is refused on both paths and nothing is written", async () => {
  signIn(STRANGER);
  const args = { target_list_id: LIST, target_ids: [TGT] };
  await expect(updateTargetList({ id: LIST, name: "x" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_target_list", { id: LIST, name: "x" }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(deleteTargetList(LIST)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_target_list", { id: LIST }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(addTargetsToList(LIST, [TGT])).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_add_to_target_list", args, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(removeTargetFromList(LIST, TGT)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_remove_from_target_list", args, STRANGER)).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a soft-deleted list is refused on both paths, for a manager too", async () => {
  stored = { ...STORED, deletedAt: new Date() };
  signIn(BOSS);
  await expect(updateTargetList({ id: LIST, name: "x" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_target_list", { id: LIST, name: "x" }, BOSS)).rejects.toThrow("NOT_FOUND");
  await expect(deleteTargetList(LIST)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_target_list", { id: LIST }, BOSS)).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a locked campaign refuses a user's member change on both paths", async () => {
  db.crm_campaigns.count.mockResolvedValue(1);
  memberIds = [TGT];
  const args = { target_list_id: LIST, target_ids: [TGT] };
  await expect(addTargetsToList(LIST, [TGT])).resolves.toEqual({ error: CAMPAIGN_LOCKED_MESSAGE });
  await expect(mcp("crm_add_to_target_list", args)).rejects.toThrow(`CONFLICT: ${CAMPAIGN_LOCKED_MESSAGE}`);
  await expect(removeTargetFromList(LIST, TGT)).resolves.toEqual({ error: CAMPAIGN_LOCKED_MESSAGE });
  await expect(mcp("crm_remove_from_target_list", args)).rejects.toThrow(`CONFLICT: ${CAMPAIGN_LOCKED_MESSAGE}`);
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a locked campaign refuses a user's delete and deactivation on both paths", async () => {
  db.crm_campaigns.count.mockResolvedValue(1);
  await expect(deleteTargetList(LIST)).resolves.toEqual({ error: CAMPAIGN_LOCKED_MESSAGE });
  await expect(mcp("crm_delete_target_list", { id: LIST })).rejects.toThrow(`CONFLICT: ${CAMPAIGN_LOCKED_MESSAGE}`);
  // MCP has no status field; deactivation is a form action only.
  await expect(updateTargetList({ id: LIST, status: false })).resolves.toEqual({ error: CAMPAIGN_LOCKED_MESSAGE });
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a locked campaign still lets a user rename the list on both paths", async () => {
  db.crm_campaigns.count.mockResolvedValue(1);
  const { fromAction, fromMcp } = await both(
    () => updateTargetList({ id: LIST, name: "New", status: true }),
    () => mcp("crm_update_target_list", { id: LIST, name: "New" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction.audit).toHaveLength(1);
});

it.each([BOSS, ADMIN])("a locked campaign does not stop a $role from deleting or deactivating", async (boss) => {
  db.crm_campaigns.count.mockResolvedValue(1);
  signIn(boss);
  await expect(updateTargetList({ id: LIST, status: false })).resolves.not.toHaveProperty("error");
  expect(writes()).toEqual([{ status: false }]);
  jest.clearAllMocks();
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => deleteTargetList(LIST),
    () => mcp("crm_delete_target_list", { id: LIST }, boss),
  );
  // Both paths write the same columns; the two deletedAt stamps may differ by a few ms.
  const deleteWrite = [{ deletedAt: expect.any(Date), deletedBy: boss.id }];
  expect(actionWrite).toEqual(deleteWrite);
  expect(mcpWrite).toEqual(deleteWrite);
  expect(fromAction).toEqual({
    audit: [{ entityType: "target_list", entityId: LIST, action: "deleted", changes: null, userId: boss.id }],
    events: [],
  });
  expect(fromMcp).toEqual(fromAction);
});

it("the lock never answers for a list outside the caller's scope", async () => {
  db.crm_campaigns.count.mockResolvedValue(1);
  signIn(STRANGER);
  await expect(deleteTargetList(LIST)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_target_list", { id: LIST }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(updateTargetList({ id: LIST, status: false })).resolves.toEqual({ error: "Forbidden" });
  expect(writes()).toEqual([]);
});

it("a column outside the allow-list is never written: the form refuses it, MCP drops it", async () => {
  const extra = { created_by: STRANGER.id, deletedAt: null };
  await expect(createTargetList({ name: "List", ...extra } as never)).resolves.toEqual({ error: "Invalid input" });
  await expect(updateTargetList({ id: LIST, name: "New", ...extra } as never)).resolves.toEqual({ error: "Invalid input" });
  expect(writes()).toEqual([]);

  await mcp("crm_create_target_list", { name: "List", ...extra });
  await mcp("crm_update_target_list", { id: LIST, name: "New", ...extra });
  expect(writes()).toEqual([
    { name: "List", created_by: OWNER.id, targets: { create: [] } },
    { name: "New" },
  ]);
});
