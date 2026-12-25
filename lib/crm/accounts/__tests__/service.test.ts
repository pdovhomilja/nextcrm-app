// Rules the account service enforces for every caller: partner limits, the
// assignee and price list checks, soft-deleted rows, the column allow-list,
// the events and restore, which needs delete's permission.

jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(async () => undefined), diffObjects: jest.fn(() => []) }));
jest.mock("@/lib/authz/scopes/crm", () => ({
  PARTNER_EDIT: { partnerEdit: true },
  assertCanWriteAccount: jest.fn(),
}));
jest.mock("@/lib/authz/assignable-user", () => ({ assertAssignableUser: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_Accounts: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
    crm_PriceLists: { findUnique: jest.fn() },
  },
}));

import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { assertCanWriteAccount } from "@/lib/authz/scopes/crm";
import { assertAssignableUser } from "@/lib/authz/assignable-user";
import { AuthorizationError } from "@/lib/authz/errors";
import * as svc from "@/lib/crm/accounts/service";
import { AccountError, accountErrorMessage } from "@/lib/crm/accounts/types";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const USER = { id: "u1", role: "user" as const };
const PARTNER = { id: "p1", role: "partner" as const };
const ADMIN = { id: "a1", role: "admin" as const };
const MANAGER = { id: "m1", role: "manager" as const };
const STORED = { id: "A", name: "Acme", assigned_to: "rep", partnerUserId: null, deletedAt: null };
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AccountError ? e.code : e));
const created = () => db.crm_Accounts.create.mock.calls[0][0].data;
const updated = () => db.crm_Accounts.update.mock.calls[0][0].data;
const events = () => (inngest.send as jest.Mock).mock.calls.map(([e]) => e.name);

beforeEach(() => {
  jest.clearAllMocks();
  db.crm_Accounts.create.mockImplementation(async ({ data }) => ({ id: "A", ...data }));
  db.crm_Accounts.update.mockImplementation(async ({ data }) => ({ ...STORED, ...data }));
  db.crm_Accounts.findUnique.mockResolvedValue(STORED);
  db.crm_PriceLists.findUnique.mockResolvedValue({ id: "L", isActive: true });
});

describe("createAccount", () => {
  it("assigns to the caller when no assignee is given, as an active account", async () => {
    await svc.createAccount(USER, { name: "X" });
    expect(created()).toMatchObject({ assigned_to: "u1", createdBy: "u1", updatedBy: "u1", status: "Active", v: 0 });
    expect(created().partnerUserId).toBeUndefined();
    expect(assertAssignableUser).not.toHaveBeenCalled();
    expect(events()).toEqual(["crm/account.saved"]);
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "created", entityId: "A", userId: "u1" }));
  });

  it("checks another assignee; an inactive one is refused and nothing is written", async () => {
    await svc.createAccount(USER, { name: "X", assigned_to: "rep" });
    expect(assertAssignableUser).toHaveBeenCalledWith(USER, "rep");
    expect(created().assigned_to).toBe("rep");

    jest.clearAllMocks();
    (assertAssignableUser as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.createAccount(USER, { name: "X", assigned_to: "inactive" }))).toBe("forbidden");
    expect(db.crm_Accounts.create).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("a partner's account names that partner and has no internal owner, whatever assigned_to says", async () => {
    await svc.createAccount(PARTNER, { name: "X", assigned_to: "rep" });
    expect(created()).toMatchObject({ assigned_to: null, partnerUserId: "p1" });
    expect(assertAssignableUser).not.toHaveBeenCalled();
  });

  it("maps an unknown price list to notFound and writes nothing", async () => {
    db.crm_PriceLists.findUnique.mockResolvedValueOnce(null);
    const err = await svc.createAccount(MANAGER, { name: "X", pricelist_id: "gone" }).catch((e) => e);
    expect(err).toBeInstanceOf(AccountError);
    expect(accountErrorMessage(err)).toBe("Price list not found");
    expect(db.crm_Accounts.create).not.toHaveBeenCalled();
  });

  it("only an admin/manager chooses a price list, and only an active one", async () => {
    expect(await code(svc.createAccount(USER, { name: "X", pricelist_id: "L" }))).toBe("forbidden");
    expect(await code(svc.createAccount(PARTNER, { name: "X", pricelist_id: "L" }))).toBe("forbidden");
    expect(db.crm_Accounts.create).not.toHaveBeenCalled();
    db.crm_PriceLists.findUnique.mockResolvedValueOnce({ id: "OLD", isActive: false });
    expect(await code(svc.createAccount(ADMIN, { name: "X", pricelist_id: "OLD" }))).toBe("notFound");
    expect(db.crm_Accounts.create).not.toHaveBeenCalled();
    expect(await code(svc.createAccount(MANAGER, { name: "X", pricelist_id: "L" }))).toBe("ok");
    expect(created().pricelist_id).toBe("L");
  });

  it("writes only account form columns", async () => {
    await svc.createAccount(USER, { name: "X", case_study_approved: true, partnerUserId: "p9", createdBy: "x", deletedAt: null } as never);
    expect(created()).not.toHaveProperty("case_study_approved");
    expect(created()).not.toHaveProperty("deletedAt");
    expect(created().partnerUserId).toBeUndefined();
    expect(created().createdBy).toBe("u1");
  });
});

describe("updateAccount", () => {
  it("checks write access with the partner opt-in, writes the diff and sends crm/account.saved", async () => {
    await svc.updateAccount(USER, "A", { name: "Y" });
    expect(assertCanWriteAccount).toHaveBeenCalledWith(USER, "A", { partnerEdit: true });
    expect(updated()).toMatchObject({ name: "Y", updatedBy: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "updated", entityId: "A" }));
    expect(events()).toEqual(["crm/account.saved"]);
  });

  it("a denied caller writes nothing", async () => {
    (assertCanWriteAccount as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.updateAccount(USER, "A", { name: "Y" }))).toBe("forbidden");
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("refuses a soft-deleted account", async () => {
    db.crm_Accounts.findUnique.mockResolvedValueOnce(null);
    expect(await code(svc.updateAccount(USER, "A", { name: "Y" }))).toBe("forbidden");
    expect(db.crm_Accounts.findUnique.mock.calls[0][0].where).toEqual({ id: "A", deletedAt: null });
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
  });

  it("checks only a new assignee other than the caller; null unassigns", async () => {
    await svc.updateAccount(USER, "A", { assigned_to: "rep" });
    await svc.updateAccount(USER, "A", { assigned_to: "u1" });
    await svc.updateAccount(USER, "A", { assigned_to: null });
    expect(assertAssignableUser).not.toHaveBeenCalled();
    expect(db.crm_Accounts.update.mock.calls[2][0].data.assigned_to).toBeNull();

    (assertAssignableUser as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.updateAccount(USER, "A", { assigned_to: "inactive" }))).toBe("forbidden");
    expect(assertAssignableUser).toHaveBeenCalledWith(USER, "inactive");
    expect(db.crm_Accounts.update).toHaveBeenCalledTimes(3);
  });

  it("a partner never changes the internal owner", async () => {
    await svc.updateAccount(PARTNER, "A", { name: "Y", assigned_to: "other" });
    expect(updated()).not.toHaveProperty("assigned_to");
    expect(assertAssignableUser).not.toHaveBeenCalled();
  });

  it("maps an unknown price list to notFound; null clears it without a lookup", async () => {
    db.crm_PriceLists.findUnique.mockResolvedValueOnce(null);
    expect(await code(svc.updateAccount(MANAGER, "A", { pricelist_id: "gone" }))).toBe("notFound");
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
    db.crm_PriceLists.findUnique.mockClear();
    await svc.updateAccount(USER, "A", { pricelist_id: null });
    expect(db.crm_PriceLists.findUnique).not.toHaveBeenCalled();
    expect(updated().pricelist_id).toBeNull();
  });

  it("only an admin/manager changes the price list; resending the stored one is not a change", async () => {
    db.crm_Accounts.findUnique.mockResolvedValue({ ...STORED, pricelist_id: "L" });
    for (const who of [USER, PARTNER]) {
      expect(await code(svc.updateAccount(who, "A", { pricelist_id: "M" }))).toBe("forbidden");
      expect(await code(svc.updateAccount(who, "A", { pricelist_id: null }))).toBe("forbidden");
    }
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
    expect(await code(svc.updateAccount(USER, "A", { name: "B", pricelist_id: "L" }))).toBe("ok");
    db.crm_PriceLists.findUnique.mockResolvedValueOnce({ id: "OLD", isActive: false });
    expect(await code(svc.updateAccount(ADMIN, "A", { pricelist_id: "OLD" }))).toBe("notFound");
    expect(await code(svc.updateAccount(MANAGER, "A", { pricelist_id: "M" }))).toBe("ok");
    expect(db.crm_Accounts.update).toHaveBeenCalledTimes(2);
    expect(db.crm_Accounts.update.mock.calls[1][0].data.pricelist_id).toBe("M");
  });

  it("writes only account form columns", async () => {
    await svc.updateAccount(USER, "A", { name: "Y", partnerUserId: "p9", case_study_approved: true, deletedAt: null } as never);
    expect(updated()).not.toHaveProperty("partnerUserId");
    expect(updated()).not.toHaveProperty("case_study_approved");
    expect(updated()).not.toHaveProperty("deletedAt");
  });
});

describe("deleteAccount", () => {
  it("soft-deletes with an audit row and crm/account.deleted; partners get no opt-in", async () => {
    await svc.deleteAccount(USER, "A");
    expect(assertCanWriteAccount).toHaveBeenCalledWith(USER, "A");
    expect(updated()).toMatchObject({ deletedBy: "u1", deletedAt: expect.any(Date) });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "deleted", entityId: "A" }));
    expect(events()).toEqual(["crm/account.deleted"]);
  });

  it("refuses an account that is already deleted", async () => {
    db.crm_Accounts.findUnique.mockResolvedValueOnce(null);
    expect(await code(svc.deleteAccount(USER, "A"))).toBe("forbidden");
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });
});

describe("restoreAccount", () => {
  it("checks delete's permission (no partner opt-in), writes an audit row and sends no event", async () => {
    db.crm_Accounts.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    await svc.restoreAccount(USER, "A");
    expect(assertCanWriteAccount).toHaveBeenCalledWith(USER, "A");
    expect(updated()).toEqual({ deletedAt: null, deletedBy: null });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "restored", userId: "u1" }));
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("lets every caller that may delete the account restore it: user, manager and admin", async () => {
    db.crm_Accounts.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    for (const who of [USER, MANAGER, ADMIN]) expect(await code(svc.restoreAccount(who, "A"))).toBe("ok");
    expect(db.crm_Accounts.update).toHaveBeenCalledTimes(3);
  });

  it("a caller who may not delete the account is refused before any read; nothing written", async () => {
    db.crm_Accounts.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    for (const who of [USER, PARTNER, MANAGER, ADMIN]) {
      (assertCanWriteAccount as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
      expect(await code(svc.restoreAccount(who, "A"))).toBe("forbidden");
    }
    expect(db.crm_Accounts.findUnique).not.toHaveBeenCalled();
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });

  it("refuses a missing id and a live account, with no audit row", async () => {
    expect(await code(svc.restoreAccount(ADMIN, "A"))).toBe("forbidden");
    db.crm_Accounts.findUnique.mockResolvedValue(null);
    expect(await code(svc.restoreAccount(ADMIN, "missing"))).toBe("forbidden");
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });
});

describe("createAccount in a transaction", () => {
  it("writes allow-listed columns through the transaction's client; audit row and event wait for the commit", async () => {
    const txCreate = jest.fn(async ({ data }) => ({ id: "T", ...data }));
    const tx = { db: { crm_Accounts: { create: txCreate } }, after: [] as (() => Promise<void>)[] };
    await svc.createAccount(USER, { name: "X", employees: "42", partnerUserId: "p1", deletedAt: new Date() } as never, tx as never);

    expect(db.crm_Accounts.create).not.toHaveBeenCalled();
    const data = txCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ name: "X", employees: "42", assigned_to: "u1", createdBy: "u1" });
    expect(data.partnerUserId).toBeUndefined();
    expect(data).not.toHaveProperty("deletedAt");
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();

    for (const run of tx.after) await run();
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "created", entityId: "T", userId: "u1" }));
    expect(events()).toEqual(["crm/account.saved"]);
  });
});

describe("restoreAccount after a parallel restore won", () => {
  it("writes only while the record is still deleted; the second restore is refused with no audit row or event", async () => {
    db.crm_Accounts.findUnique.mockResolvedValue({ deletedAt: new Date() });
    db.crm_Accounts.update.mockRejectedValueOnce(Object.assign(new Error("P2025"), { code: "P2025" }));
    expect(await code(svc.restoreAccount(ADMIN, "A"))).toBe("forbidden");
    expect(db.crm_Accounts.update.mock.calls[0][0].where).toEqual({ id: "A", deletedAt: { not: null } });
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });
});

describe("the length of the annual revenue", () => {
  const LONG = "9".repeat(101);
  const store = (annual_revenue: string | null) => db.crm_Accounts.findUnique.mockResolvedValue({ ...STORED, annual_revenue });

  it("is limited to 100 characters on create and update", async () => {
    expect(await code(svc.createAccount(USER, { name: "X", annual_revenue: LONG }))).toBe("invalid");
    expect(db.crm_Accounts.create).not.toHaveBeenCalled();
    expect(await code(svc.createAccount(USER, { name: "X", annual_revenue: "9".repeat(100) }))).toBe("ok");

    store("1000");
    const err = await svc.updateAccount(USER, "A", { annual_revenue: LONG }).catch((e) => e);
    expect(accountErrorMessage(err)).toBe("Invalid input");
    expect(db.crm_Accounts.update).not.toHaveBeenCalled();
  });

  it("does not keep an account with a longer value from being saved", async () => {
    store(LONG);
    expect(await code(svc.updateAccount(USER, "A", { name: "Y", annual_revenue: LONG }))).toBe("ok");
    expect(await code(svc.updateAccount(USER, "A", { annual_revenue: `${LONG}9` }))).toBe("invalid");
    expect(await code(svc.updateAccount(USER, "A", { annual_revenue: "1000" }))).toBe("ok");
    expect(await code(svc.updateAccount(USER, "A", { annual_revenue: null }))).toBe("ok");
  });
});
