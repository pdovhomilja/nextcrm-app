// The server actions and the MCP tools are two doors to the same contract
// service, so each operation must pass the same scope rule and leave the same
// side effects: audit row and Inngest event. Prisma and Inngest are mocked; the
// authz checks, the diff and the service run for real.

jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({
  ...jest.requireActual("@/lib/audit-log"),
  writeAuditLog: jest.fn(async () => undefined),
}));
jest.mock("@/lib/currency", () => ({
  getDefaultCurrency: jest.fn(async () => "USD"),
  getSnapshotRate: jest.fn(async () => null),
}));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn(), findFirst: jest.fn() },
    crm_Accounts: { findFirst: jest.fn() },
    crm_Contracts: {
      create: jest.fn(), update: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(),
      findMany: jest.fn(), count: jest.fn(),
    },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { createNewContract } from "@/actions/crm/contracts/create-new-contract";
import { updateContract } from "@/actions/crm/contracts/update-contract";
import { deleteContract } from "@/actions/crm/contracts/delete-contract";
import { restoreContract } from "@/actions/crm/contracts/restore-contract";
import { crmContractTools } from "@/lib/mcp/tools/crm-contracts";
import type { InputType as UpdateInput } from "@/actions/crm/contracts/update-contract/types";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const OWNER = { id: "11111111-1111-4111-8111-111111111111", role: "user" as const };
const STRANGER = { id: "44444444-4444-4444-8444-444444444444", role: "user" as const };
const BOSS = { id: "55555555-5555-4555-8555-555555555555", role: "manager" as const };
const ADMIN = { id: "66666666-6666-4666-8666-666666666666", role: "admin" as const };
const INACTIVE = "77777777-7777-4777-8777-777777777777";
const ACC = "22222222-2222-4222-8222-222222222222";
const CT = "33333333-3333-4333-8333-333333333333";
const DAY = new Date("2026-01-01T00:00:00.000Z");
const STORED = {
  id: CT, v: 0, title: "Deal", value: 10, startDate: DAY, endDate: DAY, renewalReminderDate: DAY,
  customerSignedDate: DAY, companySignedDate: DAY, description: "d", status: "NOTSTARTED", type: null,
  account: ACC, assigned_to: OWNER.id, createdBy: OWNER.id, updatedBy: null, currency: null,
  snapshot_rate: null, deletedAt: null as Date | null, deletedBy: null,
};
// What the edit form sends: every field, with the stored values.
const FORM = {
  id: CT, v: 0, title: "Deal", value: "10", startDate: DAY, endDate: DAY, renewalReminderDate: DAY,
  customerSignedDate: DAY, companySignedDate: DAY, description: "d", status: "NOTSTARTED" as UpdateInput["status"],
  account: ACC, assigned_to: OWNER.id,
};

const defined = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));

type Caller = { id: string; role: "user" | "manager" | "admin" };

const mcp = (name: string, args: unknown, user: Caller = OWNER) => {
  const tool = crmContractTools.find((t) => t.name === name)!;
  return (tool.handler as any)(tool.schema.parse(args), user.id, user);
};

function signIn(user: Caller) {
  (getSession as jest.Mock).mockResolvedValue({ user: { id: user.id, role: user.role } });
  db.users.findUnique.mockResolvedValue({ id: user.id, role: user.role });
}

// A small evaluator for the `where` shapes the contract scope builds: equality and OR.
type Row = Record<string, unknown>;
let stored: Row = {};
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([k, v]) =>
    k === "OR" ? (v as Row[]).some((w) => matches(row, w)) : (row[k] ?? null) === v);

function sideEffects() {
  return {
    audit: (writeAuditLog as jest.Mock).mock.calls.map(([p]) => p),
    events: (inngest.send as jest.Mock).mock.calls.map(([e]) => e),
  };
}
const writes = () => [...db.crm_Contracts.create.mock.calls, ...db.crm_Contracts.update.mock.calls].map(([a]) => a.data);

beforeEach(() => {
  jest.clearAllMocks();
  signIn(OWNER);
  stored = { ...STORED };
  db.users.findFirst.mockImplementation(async ({ where }) => (where.id === INACTIVE ? null : { id: where.id }));
  db.crm_Accounts.findFirst.mockResolvedValue({ id: ACC });
  db.crm_Contracts.findFirst.mockImplementation(async ({ where }) => (matches(stored, where) ? stored : null));
  db.crm_Contracts.findUnique.mockImplementation(async ({ where }) => (matches(stored, where) ? stored : null));
  db.crm_Contracts.findMany.mockImplementation(async ({ where }) => (matches(stored, where) ? [stored] : []));
  db.crm_Contracts.count.mockImplementation(async ({ where }) => (matches(stored, where) ? 1 : 0));
  db.crm_Contracts.create.mockImplementation(async ({ data }) => ({ ...STORED, ...defined(data), id: CT, lineItems: [] }));
  db.crm_Contracts.update.mockImplementation(async ({ data }) => ({ ...stored, ...defined(data) }));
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

it("create: one audit row and crm/contract.saved, the caller as creator", async () => {
  const { title, value, account, assigned_to, ...dates } = FORM;
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => createNewContract({ title, value, account, assigned_to, ...dates, id: undefined, v: undefined, status: undefined } as never),
    () => mcp("crm_create_contract", { title, value: 10, account, assigned_to }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "contract", entityId: CT, action: "created", changes: null, userId: OWNER.id }],
    events: [{ name: "crm/contract.saved", data: { record_id: CT } }],
  });
  for (const row of [actionWrite[0], mcpWrite[0]])
    expect(row).toMatchObject({ v: 0, title, value: 10, account, assigned_to, createdBy: OWNER.id, updatedBy: OWNER.id });
});

it("update: audit diff of what changed and crm/contract.saved", async () => {
  const { fromAction, fromMcp, actionWrite } = await both(
    () => updateContract({ ...FORM, title: "Renamed" }),
    () => mcp("crm_update_contract", { id: CT, title: "Renamed" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{
      entityType: "contract", entityId: CT, action: "updated", userId: OWNER.id,
      changes: [{ field: "title", old: "Deal", new: "Renamed" }],
    }],
    events: [{ name: "crm/contract.saved", data: { record_id: CT } }],
  });
  expect(actionWrite[0]).toMatchObject({ updatedBy: OWNER.id });
  expect(actionWrite[0]).not.toHaveProperty("createdBy");
});

it("delete: one audit row, no event", async () => {
  const { fromAction, fromMcp } = await both(
    () => deleteContract({ id: CT }),
    () => mcp("crm_delete_contract", { id: CT }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "contract", entityId: CT, action: "deleted", changes: null, userId: OWNER.id }],
    events: [],
  });
});

it("a manager reaches a contract someone else created on both paths, reads included", async () => {
  signIn(BOSS);
  const { fromAction, fromMcp } = await both(
    () => updateContract({ ...FORM, title: "Boss" }),
    () => mcp("crm_update_contract", { id: CT, title: "Boss" }, BOSS),
  );
  expect(fromMcp.audit).toHaveLength(1);
  expect(fromMcp).toEqual(fromAction);
  await expect(mcp("crm_get_contract", { id: CT }, BOSS)).resolves.toBeDefined();
  const list = await mcp("crm_list_contracts", { limit: 10, offset: 0 }, BOSS);
  expect(JSON.stringify(list)).toContain(CT);
});

it("a user outside the scope is refused on both paths and nothing is written", async () => {
  signIn(STRANGER);
  await expect(updateContract({ ...FORM, title: "xyz" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_contract", { id: CT, title: "xyz" }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(deleteContract({ id: CT })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_contract", { id: CT }, STRANGER)).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_get_contract", { id: CT }, STRANGER)).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a soft-deleted contract is refused on both paths, for a manager too", async () => {
  stored = { ...STORED, deletedAt: new Date() };
  signIn(BOSS);
  await expect(updateContract({ ...FORM, title: "xyz" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_contract", { id: CT, title: "xyz" }, BOSS)).rejects.toThrow("NOT_FOUND");
  await expect(deleteContract({ id: CT })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_contract", { id: CT }, BOSS)).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_get_contract", { id: CT }, BOSS)).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
});

it("an account outside the scope or an inactive assignee is refused on both paths", async () => {
  db.crm_Accounts.findFirst.mockResolvedValue(null);
  const { title } = FORM;
  const other = "88888888-8888-4888-8888-888888888888";
  await expect(updateContract({ ...FORM, account: other })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_contract", { id: CT, account: other })).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_create_contract", { title, value: 10, account: other })).rejects.toThrow("NOT_FOUND");
  db.crm_Accounts.findFirst.mockResolvedValue({ id: ACC });
  await expect(updateContract({ ...FORM, assigned_to: INACTIVE })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_contract", { id: CT, assigned_to: INACTIVE })).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_create_contract", { title, value: 10, assigned_to: INACTIVE })).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a column outside the allow-list is never written: the form and MCP drop it", async () => {
  const extra = { createdBy: STRANGER.id, deletedAt: null, snapshot_rate: 99 };
  await updateContract({ ...FORM, title: "New", ...extra } as never);
  await mcp("crm_update_contract", { id: CT, title: "New", ...extra });
  for (const row of writes()) for (const key of Object.keys(extra)) expect(row).not.toHaveProperty(key);
});

it("restore: delete's scope, a deleted contract only, one audit row", async () => {
  signIn(STRANGER);
  stored = { ...STORED, deletedAt: new Date() };
  await expect(restoreContract(CT)).resolves.toEqual({ error: "Forbidden" });
  expect(writes()).toEqual([]);
  signIn(OWNER);
  await expect(restoreContract(CT)).resolves.toEqual({ success: true });
  expect(sideEffects().audit).toEqual([{ entityType: "contract", entityId: CT, action: "restored", changes: null, userId: OWNER.id }]);
  jest.clearAllMocks();
  stored = { ...STORED };
  await expect(restoreContract(CT)).resolves.toEqual({ error: "Forbidden" });
  expect(writes()).toEqual([]);
});
