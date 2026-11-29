// The server action and the MCP tool are two doors to the same target service,
// so each operation must pass the same scope rule and leave the same side
// effects: audit row and Inngest event. Prisma and Inngest are mocked; the authz
// checks, the approval lock, the diff and the service run for real.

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
    crm_Targets: {
      create: jest.fn(), update: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(),
      findMany: jest.fn(), count: jest.fn(),
    },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
import { createTarget } from "@/actions/crm/targets/create-target";
import { updateTarget } from "@/actions/crm/targets/update-target";
import { deleteTarget } from "@/actions/crm/targets/delete-target";
import { crmTargetTools } from "@/lib/mcp/tools/crm-targets";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const OWNER = { id: "11111111-1111-4111-8111-111111111111", role: "user" as const };
const STRANGER = { id: "44444444-4444-4444-8444-444444444444", role: "user" as const };
const BOSS = { id: "55555555-5555-4555-8555-555555555555", role: "manager" as const };
const TGT = "33333333-3333-4333-8333-333333333333";
const STORED = {
  id: TGT, first_name: null, last_name: "Doe", email: "doe@x.test", company: null, position: null,
  status: true, do_not_email: false, created_by: OWNER.id, updatedBy: null,
  deletedAt: null as Date | null, deletedBy: null,
};

const defined = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));

type Caller = { id: string; role: "user" | "manager" };

const mcp = (name: string, args: unknown, user: Caller = OWNER) => {
  const tool = crmTargetTools.find((t) => t.name === name)!;
  return (tool.handler as any)(tool.schema.parse(args), user.id, user);
};

function signIn(user: Caller) {
  (getSession as jest.Mock).mockResolvedValue({ user: { id: user.id } });
  db.users.findUnique.mockResolvedValue({ id: user.id, role: user.role });
}

// A small evaluator for the `where` shapes the target scope builds (equality only).
type Row = Record<string, unknown>;
let stored: Row = {};
const matches = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => (row[k] ?? null) === v);

function sideEffects() {
  return {
    audit: (writeAuditLog as jest.Mock).mock.calls.map(([p]) => p),
    events: (inngest.send as jest.Mock).mock.calls.map(([e]) => e),
  };
}
const writes = () => [...db.crm_Targets.create.mock.calls, ...db.crm_Targets.update.mock.calls].map(([a]) => a.data);

beforeEach(() => {
  jest.clearAllMocks();
  signIn(OWNER);
  stored = { ...STORED };
  db.crm_campaigns.count.mockResolvedValue(0);
  db.crm_Targets.findFirst.mockImplementation(async ({ where }) => (matches(stored, where) ? stored : null));
  db.crm_Targets.findUnique.mockImplementation(async ({ where }) => (matches(stored, where) ? stored : null));
  db.crm_Targets.findMany.mockImplementation(async ({ where }) => (matches(stored, where) ? [stored] : []));
  db.crm_Targets.count.mockImplementation(async ({ where }) => (matches(stored, where) ? 1 : 0));
  db.crm_Targets.create.mockImplementation(async ({ data }) => ({ ...STORED, ...defined(data), id: TGT }));
  db.crm_Targets.update.mockImplementation(async ({ data }) => ({ ...stored, ...defined(data) }));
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

it("create: same row, one audit row and crm/target.saved", async () => {
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => createTarget({ last_name: "Doe", email: "doe@x.test" }),
    () => mcp("crm_create_target", { last_name: "Doe", email: "doe@x.test" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "target", entityId: TGT, action: "created", changes: null, userId: OWNER.id }],
    events: [{ name: "crm/target.saved", data: { record_id: TGT } }],
  });
  expect(mcpWrite).toEqual(actionWrite);
  expect(actionWrite).toEqual([{ last_name: "Doe", email: "doe@x.test", created_by: OWNER.id }]);
});

it("update: audit diff and crm/target.saved", async () => {
  const { fromAction, fromMcp } = await both(
    () => updateTarget({ id: TGT, email: "new@x.test" }),
    () => mcp("crm_update_target", { id: TGT, email: "new@x.test" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{
      entityType: "target", entityId: TGT, action: "updated", userId: OWNER.id,
      changes: [{ field: "email", old: "doe@x.test", new: "new@x.test" }],
    }],
    events: [{ name: "crm/target.saved", data: { record_id: TGT } }],
  });
});

it("delete: one audit row, no event", async () => {
  const { fromAction, fromMcp } = await both(
    () => deleteTarget(TGT),
    () => mcp("crm_delete_target", { id: TGT }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "target", entityId: TGT, action: "deleted", changes: null, userId: OWNER.id }],
    events: [],
  });
});

it("a manager reaches a target someone else created on both paths, reads included", async () => {
  signIn(BOSS);
  const { fromAction, fromMcp } = await both(
    () => updateTarget({ id: TGT, email: "boss@x.test" }),
    () => mcp("crm_update_target", { id: TGT, email: "boss@x.test" }, BOSS),
  );
  expect(fromMcp.audit).toHaveLength(1);
  expect(fromMcp).toEqual(fromAction);
  await expect(mcp("crm_get_target", { id: TGT }, BOSS)).resolves.toBeDefined();
  expect(db.crm_Targets.findMany).not.toHaveBeenCalled();
  const list = await mcp("crm_list_targets", { limit: 10, offset: 0 }, BOSS);
  expect(JSON.stringify(list)).toContain(TGT);
});

it("a user outside the scope is refused on both paths and nothing is written", async () => {
  signIn(STRANGER);
  await expect(updateTarget({ id: TGT, email: "x@x.test" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_target", { id: TGT, email: "x@x.test" }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(deleteTarget(TGT)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_target", { id: TGT }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_get_target", { id: TGT }, STRANGER)).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a soft-deleted target is refused on both paths, for a manager too", async () => {
  stored = { ...STORED, deletedAt: new Date() };
  signIn(BOSS);
  await expect(updateTarget({ id: TGT, email: "x@x.test" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_target", { id: TGT, email: "x@x.test" }, BOSS)).rejects.toThrow("NOT_FOUND");
  await expect(deleteTarget(TGT)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_target", { id: TGT }, BOSS)).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_get_target", { id: TGT }, BOSS)).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
});

it("a locked campaign refuses a user's change to a sent field on both paths", async () => {
  db.crm_campaigns.count.mockResolvedValue(1);
  await expect(updateTarget({ id: TGT, email: "x@x.test" })).resolves.toEqual({ error: CAMPAIGN_LOCKED_MESSAGE });
  await expect(mcp("crm_update_target", { id: TGT, email: "x@x.test" })).rejects.toThrow(`CONFLICT: ${CAMPAIGN_LOCKED_MESSAGE}`);
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a column outside the allow-list is never written: the form refuses it, MCP drops it", async () => {
  const extra = { do_not_email: true, created_by: STRANGER.id };
  await expect(createTarget({ last_name: "Doe", ...extra } as never)).resolves.toEqual({ error: "Invalid input" });
  await expect(updateTarget({ id: TGT, email: "new@x.test", ...extra } as never)).resolves.toEqual({ error: "Invalid input" });
  expect(writes()).toEqual([]);

  await mcp("crm_create_target", { last_name: "Doe", ...extra });
  await mcp("crm_update_target", { id: TGT, email: "new@x.test", ...extra });
  expect(writes()).toEqual([
    { last_name: "Doe", created_by: OWNER.id },
    { email: "new@x.test", updatedBy: OWNER.id },
  ]);
});
