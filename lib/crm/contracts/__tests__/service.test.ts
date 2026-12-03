// Rules the contract service enforces for every caller: the role-based scope,
// soft-deleted rows, the account and assignee checks, the column allow-list, the
// audit row and crm/contract.saved, and admin-only restore.

jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(async () => undefined), diffObjects: jest.fn(() => []) }));
jest.mock("@/lib/authz/scopes/crm", () => ({ DELETED_ROW: { deleted: true }, assertCanWriteContract: jest.fn(), assertCanWriteAccount: jest.fn() }));
jest.mock("@/lib/authz/assignable-user", () => ({ assertAssignableUser: jest.fn() }));
jest.mock("@/lib/currency", () => ({
  getDefaultCurrency: jest.fn(async () => "USD"),
  getSnapshotRate: jest.fn(async () => null),
}));
jest.mock("@/lib/prisma", () => ({
  prismadb: { crm_Contracts: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() } },
}));

import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { assertCanWriteAccount, assertCanWriteContract } from "@/lib/authz/scopes/crm";
import { assertAssignableUser } from "@/lib/authz/assignable-user";
import { getSnapshotRate } from "@/lib/currency";
import { AuthorizationError } from "@/lib/authz/errors";
import * as svc from "@/lib/crm/contracts/service";
import { ContractError } from "@/lib/crm/contracts/types";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const USER = { id: "u1", role: "user" as const };
const ADMIN = { id: "a1", role: "admin" as const };
const MANAGER = { id: "m1", role: "manager" as const };
const STORED = { id: "C", title: "Deal", value: 10, account: "A", assigned_to: "u1", createdBy: "u1", deletedAt: null };
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ContractError ? e.code : e));
const created = () => db.crm_Contracts.create.mock.calls[0][0].data;
const updated = () => db.crm_Contracts.update.mock.calls[0][0].data;
const events = () => (inngest.send as jest.Mock).mock.calls.map(([e]) => e);
const nothingWritten = () => {
  expect(db.crm_Contracts.create).not.toHaveBeenCalled();
  expect(db.crm_Contracts.update).not.toHaveBeenCalled();
  expect(writeAuditLog).not.toHaveBeenCalled();
  expect(inngest.send).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  (assertCanWriteContract as jest.Mock).mockReset();
  (assertCanWriteAccount as jest.Mock).mockReset();
  (assertAssignableUser as jest.Mock).mockReset();
  db.crm_Contracts.create.mockImplementation(async ({ data }) => ({ id: "C", ...data, lineItems: [] }));
  db.crm_Contracts.update.mockImplementation(async ({ data }) => ({ ...STORED, ...data }));
  db.crm_Contracts.findUnique.mockResolvedValue(STORED);
});

describe("createContract", () => {
  it("writes the caller as creator, then one audit row and crm/contract.saved", async () => {
    await svc.createContract(USER, { title: "Deal", value: 10 });
    expect(created()).toEqual({ v: 0, title: "Deal", value: 10, createdBy: "u1", updatedBy: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "contract", entityId: "C", action: "created", changes: null, userId: "u1" });
    expect(events()).toEqual([{ name: "crm/contract.saved", data: { record_id: "C" } }]);
  });

  it("writes only the allow-listed columns, whatever else the caller sent", async () => {
    const input = { title: "Deal", value: 10, createdBy: "other", deletedAt: null, snapshot_rate: 9, id: "X" };
    await svc.createContract(USER, input as never);
    expect(created()).toEqual({ v: 0, title: "Deal", value: 10, createdBy: "u1", updatedBy: "u1" });
  });

  it("stores the exchange rate when a currency is set", async () => {
    (getSnapshotRate as jest.Mock).mockResolvedValueOnce("1.5");
    await svc.createContract(USER, { title: "Deal", value: 10, currency: "EUR" });
    expect(created()).toMatchObject({ currency: "EUR", snapshot_rate: 1.5 });
  });

  it("creates the given line items with the contract, the caller as their creator", async () => {
    const item = { name: "Seat", quantity: 2, unit_price: 5, line_total: 10, currency: "USD", createdBy: "x" };
    await svc.createContract(USER, { title: "Deal", value: 10 }, [item as never]);
    expect(created().lineItems).toEqual({ create: [{ name: "Seat", quantity: 2, unit_price: 5, line_total: 10, currency: "USD", createdBy: "u1" }] });
  });

  it("writes one contract_line_item audit row per nested line item, after the contract's", async () => {
    db.crm_Contracts.create.mockImplementationOnce(async () => ({ id: "C", lineItems: [{ id: "L1" }, { id: "L2" }] }));
    const item = { name: "Seat", quantity: 1, unit_price: 5, line_total: 5, currency: "USD" };
    await svc.createContract(USER, { title: "Deal", value: 10 }, [item, item] as never);
    expect((writeAuditLog as jest.Mock).mock.calls.map(([p]) => p)).toEqual([
      { entityType: "contract", entityId: "C", action: "created", changes: null, userId: "u1" },
      { entityType: "contract_line_item", entityId: "L1", action: "created", changes: null, userId: "u1" },
      { entityType: "contract_line_item", entityId: "L2", action: "created", changes: null, userId: "u1" },
    ]);
  });

  it("needs write on the linked account and an assignable assignee", async () => {
    await svc.createContract(USER, { title: "Deal", value: 10, account: "A", assigned_to: "u2" });
    expect(assertCanWriteAccount).toHaveBeenCalledWith(USER, "A");
    expect(assertAssignableUser).toHaveBeenCalledWith(USER, "u2");
  });

  it("refuses an account outside the scope and writes nothing", async () => {
    (assertCanWriteAccount as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.createContract(USER, { title: "Deal", value: 10, account: "A" }))).toBe("forbidden");
    nothingWritten();
  });

  it("refuses an assignee that is not assignable and writes nothing", async () => {
    (assertAssignableUser as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.createContract(USER, { title: "Deal", value: 10, assigned_to: "u2" }))).toBe("forbidden");
    nothingWritten();
  });
});

describe("updateContract", () => {
  it("writes the allow-listed columns, then an audit row and crm/contract.saved", async () => {
    await svc.updateContract(USER, "C", { title: "New", createdBy: "u9", deletedAt: null } as never);
    expect(assertCanWriteContract).toHaveBeenCalledWith(USER, "C");
    expect(updated()).toEqual({ title: "New", updatedBy: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "contract", entityId: "C", action: "updated", userId: "u1" }));
    expect(events()).toEqual([{ name: "crm/contract.saved", data: { record_id: "C" } }]);
  });

  it("checks only a changed account and a changed assignee", async () => {
    await svc.updateContract(USER, "C", { account: "A", assigned_to: "u1" });
    expect(assertCanWriteAccount).not.toHaveBeenCalled();
    expect(assertAssignableUser).not.toHaveBeenCalled();
    await svc.updateContract(USER, "C", { account: "B", assigned_to: "u2" });
    expect(assertCanWriteAccount).toHaveBeenCalledWith(USER, "B");
    expect(assertAssignableUser).toHaveBeenCalledWith(USER, "u2");
  });

  it("refuses a caller outside the scope and writes nothing", async () => {
    (assertCanWriteContract as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.updateContract(USER, "C", { title: "New" }))).toBe("forbidden");
    nothingWritten();
  });

  it("refuses a soft-deleted contract like a foreign one", async () => {
    db.crm_Contracts.findUnique.mockResolvedValue(null);
    expect(await code(svc.updateContract(MANAGER, "C", { title: "New" }))).toBe("forbidden");
    expect(db.crm_Contracts.findUnique).toHaveBeenCalledWith({ where: { id: "C", deletedAt: null } });
    nothingWritten();
  });

  it("refuses a move to an account outside the scope and writes nothing", async () => {
    (assertCanWriteAccount as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.updateContract(USER, "C", { account: "B" }))).toBe("forbidden");
    nothingWritten();
  });
});

describe("deleteContract", () => {
  it("soft-deletes with one audit row and no event", async () => {
    await svc.deleteContract(USER, "C");
    expect(assertCanWriteContract).toHaveBeenCalledWith(USER, "C");
    expect(updated()).toEqual({ deletedAt: expect.any(Date), deletedBy: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "contract", entityId: "C", action: "deleted", changes: null, userId: "u1" });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("refuses a caller outside the scope, and a contract that is already deleted", async () => {
    (assertCanWriteContract as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.deleteContract(USER, "C"))).toBe("forbidden");
    db.crm_Contracts.findUnique.mockResolvedValue(null);
    expect(await code(svc.deleteContract(ADMIN, "C"))).toBe("forbidden");
    nothingWritten();
  });
});

describe("restoreContract", () => {
  it("checks delete's permission on the deleted row, with one audit row", async () => {
    db.crm_Contracts.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    await svc.restoreContract(USER, "C");
    expect(assertCanWriteContract).toHaveBeenCalledWith(USER, "C", { deleted: true });
    expect(updated()).toEqual({ deletedAt: null, deletedBy: null });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "contract", entityId: "C", action: "restored", changes: null, userId: "u1" });
  });

  it("lets every caller that may delete the contract restore it: user, manager and admin", async () => {
    db.crm_Contracts.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    for (const who of [USER, MANAGER, ADMIN]) expect(await code(svc.restoreContract(who, "C"))).toBe("ok");
    expect(db.crm_Contracts.update).toHaveBeenCalledTimes(3);
  });

  it("refuses a missing id and a contract that is not deleted, with no audit row", async () => {
    expect(await code(svc.restoreContract(ADMIN, "C"))).toBe("forbidden");
    db.crm_Contracts.findUnique.mockResolvedValue(null);
    expect(await code(svc.restoreContract(ADMIN, "missing"))).toBe("forbidden");
    nothingWritten();
  });

  it("a caller who may not delete the contract is refused before any read; nothing written", async () => {
    db.crm_Contracts.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    for (const who of [USER, MANAGER, ADMIN]) {
      (assertCanWriteContract as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
      expect(await code(svc.restoreContract(who, "C"))).toBe("forbidden");
    }
    expect(db.crm_Contracts.findUnique).not.toHaveBeenCalled();
    nothingWritten();
  });
});

describe("restoreContract after a parallel restore won", () => {
  it("writes only while the record is still deleted; the second restore is refused with no audit row or event", async () => {
    db.crm_Contracts.findUnique.mockResolvedValue({ deletedAt: new Date() });
    db.crm_Contracts.update.mockRejectedValueOnce(Object.assign(new Error("P2025"), { code: "P2025" }));
    expect(await code(svc.restoreContract(ADMIN, "C"))).toBe("forbidden");
    expect(db.crm_Contracts.update.mock.calls[0][0].where).toEqual({ id: "C", deletedAt: { not: null } });
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });
});
