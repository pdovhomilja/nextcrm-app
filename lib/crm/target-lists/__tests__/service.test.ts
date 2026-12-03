// Rules the target list service enforces for every caller: the role-based
// scope, soft-deleted lists, the column allow-list, the campaign approval lock
// on members, delete and deactivation, the audit row and
// crm/target-list.saved, and admin-only restore.

jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(async () => undefined), diffObjects: jest.fn(() => []) }));
jest.mock("@/lib/authz/scopes/crm", () => ({ DELETED_ROW: { deleted: true }, assertCanWriteTargetList: jest.fn(), filterAuthorizedTargetIds: jest.fn() }));
jest.mock("@/lib/campaigns/approval-lock", () => {
  const actual = jest.requireActual("@/lib/campaigns/approval-lock");
  return { ...actual, assertTargetListEditable: jest.fn() };
});
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_TargetLists: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
    targetsToTargetLists: { findMany: jest.fn(), createManyAndReturn: jest.fn(), deleteMany: jest.fn() },
  },
}));

import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { assertCanWriteTargetList, filterAuthorizedTargetIds } from "@/lib/authz/scopes/crm";
import { assertTargetListEditable, CampaignLockedError } from "@/lib/campaigns/approval-lock";
import { AuthorizationError } from "@/lib/authz/errors";
import * as svc from "@/lib/crm/target-lists/service";
import { TargetListError } from "@/lib/crm/target-lists/types";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const USER = { id: "u1", role: "user" as const };
const PARTNER = { id: "p1", role: "partner" as const };
const ADMIN = { id: "a1", role: "admin" as const };
const MANAGER = { id: "m1", role: "manager" as const };
const STORED = { id: "L", name: "List", description: null, status: true, created_by: "u1", deletedAt: null };
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof TargetListError ? e.code : e));
const created = () => db.crm_TargetLists.create.mock.calls[0][0].data;
const updated = () => db.crm_TargetLists.update.mock.calls[0][0].data;
const audits = () => (writeAuditLog as jest.Mock).mock.calls.map(([p]) => p);
const events = () => (inngest.send as jest.Mock).mock.calls.map(([e]) => e);
const SAVED = [{ name: "crm/target-list.saved", data: { record_id: "L" } }];
const nothingWritten = () => {
  expect(db.crm_TargetLists.create).not.toHaveBeenCalled();
  expect(db.crm_TargetLists.update).not.toHaveBeenCalled();
  expect(db.targetsToTargetLists.createManyAndReturn).not.toHaveBeenCalled();
  expect(db.targetsToTargetLists.deleteMany).not.toHaveBeenCalled();
  expect(writeAuditLog).not.toHaveBeenCalled();
  expect(inngest.send).not.toHaveBeenCalled();
};
const denyScope = () => (assertCanWriteTargetList as jest.Mock).mockRejectedValueOnce(new AuthorizationError());

beforeEach(() => {
  jest.clearAllMocks();
  (assertTargetListEditable as jest.Mock).mockReset(); // drops an unused mockRejectedValueOnce
  db.crm_TargetLists.create.mockImplementation(async ({ data }) => ({ id: "L", ...data }));
  db.crm_TargetLists.update.mockImplementation(async ({ data }) => ({ ...STORED, ...data }));
  db.crm_TargetLists.findUnique.mockResolvedValue(STORED);
  db.targetsToTargetLists.findMany.mockResolvedValue([]);
  db.targetsToTargetLists.createManyAndReturn.mockImplementation(async ({ data }) => data.map(({ target_id }: { target_id: string }) => ({ target_id })));
  db.targetsToTargetLists.deleteMany.mockResolvedValue({ count: 1 });
  (filterAuthorizedTargetIds as jest.Mock).mockImplementation(async (_u, ids) => ids);
});

describe("createTargetList", () => {
  it("writes the caller as creator, then one audit row and crm/target-list.saved", async () => {
    await svc.createTargetList(USER, { name: "List", description: "d" });
    expect(created()).toEqual({ name: "List", description: "d", created_by: "u1", targets: { create: [] } });
    expect(audits()).toEqual([{ entityType: "target_list", entityId: "L", action: "created", changes: null, userId: "u1" }]);
    expect(events()).toEqual(SAVED);
  });

  it("seeds only the targets the caller may reach", async () => {
    (filterAuthorizedTargetIds as jest.Mock).mockResolvedValueOnce(["t1"]);
    await svc.createTargetList(USER, { name: "List" }, ["t1", "t2"]);
    expect(filterAuthorizedTargetIds).toHaveBeenCalledWith(USER, ["t1", "t2"]);
    expect(created().targets).toEqual({ create: [{ target_id: "t1" }] });
  });

  it("writes only the allow-listed columns, whatever else the caller sent", async () => {
    await svc.createTargetList(USER, { name: "List", created_by: "other", deletedAt: new Date() } as never);
    expect(created()).toEqual({ name: "List", created_by: "u1", targets: { create: [] } });
  });

  it("refuses a partner and writes nothing", async () => {
    expect(await code(svc.createTargetList(PARTNER, { name: "List" }))).toBe("forbidden");
    nothingWritten();
  });
});

describe("updateTargetList", () => {
  it("writes the allow-listed columns, then an audit row and crm/target-list.saved", async () => {
    await svc.updateTargetList(USER, "L", { name: "New", created_by: "other" } as never);
    expect(assertCanWriteTargetList).toHaveBeenCalledWith(USER, "L");
    expect(updated()).toEqual({ name: "New" });
    expect(audits()).toEqual([{ entityType: "target_list", entityId: "L", action: "updated", changes: [], userId: "u1" }]);
    expect(events()).toEqual(SAVED);
  });

  it("refuses a list outside the caller's scope and writes nothing", async () => {
    denyScope();
    expect(await code(svc.updateTargetList(USER, "L", { name: "New" }))).toBe("forbidden");
    nothingWritten();
  });

  it("refuses a soft-deleted list, for a manager too", async () => {
    db.crm_TargetLists.findUnique.mockResolvedValue(null);
    expect(await code(svc.updateTargetList(MANAGER, "L", { name: "New" }))).toBe("forbidden");
    expect(db.crm_TargetLists.findUnique).toHaveBeenCalledWith({ where: { id: "L", deletedAt: null } });
    nothingWritten();
  });

  it("deactivating a list used by a locked campaign throws CampaignLockedError and writes nothing", async () => {
    (assertTargetListEditable as jest.Mock).mockRejectedValueOnce(new CampaignLockedError());
    await expect(svc.updateTargetList(USER, "L", { name: "New", status: false })).rejects.toBeInstanceOf(CampaignLockedError);
    expect(assertTargetListEditable).toHaveBeenCalledWith(USER, "L");
    nothingWritten();
  });

  it("checks scope before the lock on deactivation", async () => {
    denyScope();
    expect(await code(svc.updateTargetList(USER, "L", { status: false }))).toBe("forbidden");
    expect(assertTargetListEditable).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("other edits, activation and a resent inactive status are not locked", async () => {
    await svc.updateTargetList(USER, "L", { name: "New", description: "d", status: true });
    db.crm_TargetLists.findUnique.mockResolvedValue({ ...STORED, status: false });
    await svc.updateTargetList(USER, "L", { name: "Newer", status: false });
    expect(assertTargetListEditable).not.toHaveBeenCalled();
    expect(db.crm_TargetLists.update).toHaveBeenCalledTimes(2);
  });
});

describe("deleteTargetList", () => {
  it("soft-deletes with the caller as deleter and one audit row, no event", async () => {
    await svc.deleteTargetList(USER, "L");
    expect(updated()).toEqual({ deletedAt: expect.any(Date), deletedBy: "u1" });
    expect(audits()).toEqual([{ entityType: "target_list", entityId: "L", action: "deleted", changes: null, userId: "u1" }]);
    expect(events()).toEqual([]);
  });

  it("refuses a list outside the caller's scope", async () => {
    denyScope();
    expect(await code(svc.deleteTargetList(USER, "L"))).toBe("forbidden");
    expect(assertTargetListEditable).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("a locked campaign throws CampaignLockedError and writes nothing", async () => {
    (assertTargetListEditable as jest.Mock).mockRejectedValueOnce(new CampaignLockedError());
    await expect(svc.deleteTargetList(USER, "L")).rejects.toBeInstanceOf(CampaignLockedError);
    expect(assertTargetListEditable).toHaveBeenCalledWith(USER, "L");
    nothingWritten();
  });
});

describe("addTargetsToList", () => {
  it("links only reachable targets, audits the rows it inserted and sends crm/target-list.saved", async () => {
    (filterAuthorizedTargetIds as jest.Mock).mockResolvedValueOnce(["t1", "t2"]);
    // t1 is already a member, so skipDuplicates inserts only t2.
    db.targetsToTargetLists.createManyAndReturn.mockResolvedValueOnce([{ target_id: "t2" }]);
    const res = await svc.addTargetsToList(USER, "L", ["t1", "t2", "t3"]);
    expect(db.targetsToTargetLists.createManyAndReturn.mock.calls[0][0]).toEqual({
      data: [{ target_id: "t1", target_list_id: "L" }, { target_id: "t2", target_list_id: "L" }],
      skipDuplicates: true, select: { target_id: true },
    });
    expect(res).toEqual({ count: 1, targetIds: ["t1", "t2"] });
    expect(audits()).toEqual([{
      entityType: "target_list", entityId: "L", action: "relation_added", userId: "u1",
      changes: [{ field: "targets", old: null, new: ["t2"] }],
    }]);
    expect(events()).toEqual(SAVED);
  });

  it("audits only what this call inserted when another add got there first", async () => {
    // A concurrent add inserted t1 after any pre-read could have run; this call inserts t2 only.
    db.targetsToTargetLists.findMany.mockResolvedValue([]);
    db.targetsToTargetLists.createManyAndReturn.mockResolvedValueOnce([{ target_id: "t2" }]);
    await svc.addTargetsToList(USER, "L", ["t1", "t2"]);
    expect(audits()[0].changes).toEqual([{ field: "targets", old: null, new: ["t2"] }]);
  });

  it("writes no audit row and no event when nothing was added", async () => {
    db.targetsToTargetLists.createManyAndReturn.mockResolvedValueOnce([]);
    expect(await svc.addTargetsToList(USER, "L", ["t1"])).toEqual({ count: 0, targetIds: ["t1"] });
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("checks scope before the lock, so the lock never reveals a foreign list", async () => {
    denyScope();
    expect(await code(svc.addTargetsToList(USER, "L", ["t1"]))).toBe("forbidden");
    expect(assertTargetListEditable).not.toHaveBeenCalled();
    nothingWritten();
  });

  it("a locked campaign throws CampaignLockedError and writes nothing", async () => {
    (assertTargetListEditable as jest.Mock).mockRejectedValueOnce(new CampaignLockedError());
    await expect(svc.addTargetsToList(USER, "L", ["t1"])).rejects.toBeInstanceOf(CampaignLockedError);
    expect(assertTargetListEditable).toHaveBeenCalledWith(USER, "L");
    nothingWritten();
  });
});

describe("removeTargetsFromList", () => {
  it("unlinks the members among the ids, audits them and sends crm/target-list.saved", async () => {
    db.targetsToTargetLists.findMany.mockResolvedValueOnce([{ target_id: "t1" }]);
    const res = await svc.removeTargetsFromList(USER, "L", ["t1", "t9"]);
    expect(db.targetsToTargetLists.deleteMany.mock.calls[0][0]).toEqual({
      where: { target_list_id: "L", target_id: { in: ["t1"] } },
    });
    expect(res).toEqual({ count: 1 });
    expect(audits()).toEqual([{
      entityType: "target_list", entityId: "L", action: "relation_removed", userId: "u1",
      changes: [{ field: "targets", old: ["t1"], new: null }],
    }]);
    expect(events()).toEqual(SAVED);
  });

  it("writes nothing when none of the ids is a member", async () => {
    expect(await svc.removeTargetsFromList(USER, "L", ["t9"])).toEqual({ count: 0 });
    nothingWritten();
  });

  it("a locked campaign throws CampaignLockedError and writes nothing", async () => {
    (assertTargetListEditable as jest.Mock).mockRejectedValueOnce(new CampaignLockedError());
    await expect(svc.removeTargetsFromList(USER, "L", ["t1"])).rejects.toBeInstanceOf(CampaignLockedError);
    nothingWritten();
  });

  it("refuses a list outside the caller's scope", async () => {
    denyScope();
    expect(await code(svc.removeTargetsFromList(USER, "L", ["t1"]))).toBe("forbidden");
    nothingWritten();
  });
});

describe("restoreTargetList", () => {
  it("checks delete's scope on the deleted row and the campaign lock, with one audit row", async () => {
    db.crm_TargetLists.findUnique.mockResolvedValue({ deletedAt: new Date() });
    await svc.restoreTargetList(USER, "L");
    expect(assertCanWriteTargetList).toHaveBeenCalledWith(USER, "L", { deleted: true });
    expect(assertTargetListEditable).toHaveBeenCalledWith(USER, "L");
    expect(updated()).toEqual({ deletedAt: null, deletedBy: null });
    expect(audits()).toEqual([{ entityType: "target_list", entityId: "L", action: "restored", changes: null, userId: "u1" }]);
  });

  it("lets every caller that may delete the list restore it: user, manager and admin", async () => {
    db.crm_TargetLists.findUnique.mockResolvedValue({ deletedAt: new Date() });
    for (const who of [USER, MANAGER, ADMIN]) expect(await code(svc.restoreTargetList(who, "L"))).toBe("ok");
    expect(db.crm_TargetLists.update).toHaveBeenCalledTimes(3);
  });

  it("refuses a caller outside delete's scope before any read, and a list in a locked campaign", async () => {
    db.crm_TargetLists.findUnique.mockResolvedValue({ deletedAt: new Date() });
    for (const who of [USER, PARTNER, MANAGER, ADMIN]) {
      denyScope();
      expect(await code(svc.restoreTargetList(who, "L"))).toBe("forbidden");
    }
    expect(db.crm_TargetLists.findUnique).not.toHaveBeenCalled();
    (assertTargetListEditable as jest.Mock).mockRejectedValueOnce(new CampaignLockedError());
    await expect(svc.restoreTargetList(USER, "L")).rejects.toBeInstanceOf(CampaignLockedError);
    nothingWritten();
  });

  it("refuses a missing id and a live list, so no restored row is written", async () => {
    db.crm_TargetLists.findUnique.mockResolvedValueOnce(null);
    expect(await code(svc.restoreTargetList(ADMIN, "L"))).toBe("forbidden");
    db.crm_TargetLists.findUnique.mockResolvedValueOnce({ deletedAt: null });
    expect(await code(svc.restoreTargetList(ADMIN, "L"))).toBe("forbidden");
    nothingWritten();
  });
});

describe("restoreTargetList after a parallel restore won", () => {
  it("writes only while the record is still deleted; the second restore is refused with no audit row or event", async () => {
    db.crm_TargetLists.findUnique.mockResolvedValue({ deletedAt: new Date() });
    db.crm_TargetLists.update.mockRejectedValueOnce(Object.assign(new Error("P2025"), { code: "P2025" }));
    expect(await code(svc.restoreTargetList(ADMIN, "L"))).toBe("forbidden");
    expect(db.crm_TargetLists.update.mock.calls[0][0].where).toEqual({ id: "L", deletedAt: { not: null } });
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });
});
