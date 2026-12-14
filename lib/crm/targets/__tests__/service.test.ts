// Rules the target service enforces for every caller: the role-based scope,
// soft-deleted rows, the column allow-list, the campaign approval lock, the
// audit row and crm/target.saved, and admin-only restore.

jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(async () => undefined), diffObjects: jest.fn(() => []) }));
jest.mock("@/lib/authz/scopes/crm", () => ({ assertCanWriteTarget: jest.fn() }));
jest.mock("@/lib/campaigns/approval-lock", () => {
  const actual = jest.requireActual("@/lib/campaigns/approval-lock");
  return { ...actual, assertTargetEditable: jest.fn(), assertTargetRestorable: jest.fn() };
});
jest.mock("@/lib/prisma", () => ({
  prismadb: { crm_Targets: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() } },
}));

import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { assertCanWriteTarget } from "@/lib/authz/scopes/crm";
import { assertTargetEditable, CampaignLockedError } from "@/lib/campaigns/approval-lock";
import { AuthorizationError } from "@/lib/authz/errors";
import * as svc from "@/lib/crm/targets/service";
import { TargetError } from "@/lib/crm/targets/types";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const USER = { id: "u1", role: "user" as const };
const PARTNER = { id: "p1", role: "partner" as const };
const ADMIN = { id: "a1", role: "admin" as const };
const MANAGER = { id: "m1", role: "manager" as const };
const STORED = { id: "T", last_name: "Doe", email: "a@x.test", created_by: "u1", deletedAt: null };
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof TargetError ? e.code : e));
const created = () => db.crm_Targets.create.mock.calls[0][0].data;
const updated = () => db.crm_Targets.update.mock.calls[0][0].data;
const events = () => (inngest.send as jest.Mock).mock.calls.map(([e]) => e);
const nothingWritten = () => {
  expect(db.crm_Targets.create).not.toHaveBeenCalled();
  expect(db.crm_Targets.update).not.toHaveBeenCalled();
  expect(writeAuditLog).not.toHaveBeenCalled();
  expect(inngest.send).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  db.crm_Targets.create.mockImplementation(async ({ data }) => ({ id: "T", ...data }));
  db.crm_Targets.update.mockImplementation(async ({ data }) => ({ ...STORED, ...data }));
  db.crm_Targets.findUnique.mockResolvedValue(STORED);
});

describe("createTarget", () => {
  it("writes the caller as creator, then one audit row and crm/target.saved", async () => {
    await svc.createTarget(USER, { last_name: "Doe", email: "a@x.test" });
    expect(created()).toEqual({ last_name: "Doe", email: "a@x.test", created_by: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "target", entityId: "T", action: "created", changes: null, userId: "u1" });
    expect(events()).toEqual([{ name: "crm/target.saved", data: { record_id: "T" } }]);
  });

  it("writes only the allow-listed columns, whatever else the caller sent", async () => {
    const input = { last_name: "Doe", do_not_email: true, created_by: "other", deletedAt: null, converted_account_id: "A", tags: ["x"] };
    await svc.createTarget(USER, input as never);
    expect(created()).toEqual({ last_name: "Doe", created_by: "u1" });
  });

  it("stores an empty last name when only a company is given", async () => {
    await svc.createTarget(USER, { company: "Acme" });
    expect(created()).toEqual({ last_name: "", company: "Acme", created_by: "u1" });
  });

  it("refuses a partner and writes nothing", async () => {
    expect(await code(svc.createTarget(PARTNER, { last_name: "Doe" }))).toBe("forbidden");
    nothingWritten();
  });
});

describe("updateTarget", () => {
  it("writes the allow-listed columns, then an audit row and crm/target.saved", async () => {
    await svc.updateTarget(USER, "T", { email: "b@x.test", do_not_email: false, created_by: "u9" } as never);
    expect(assertCanWriteTarget).toHaveBeenCalledWith(USER, "T");
    expect(updated()).toEqual({ email: "b@x.test", updatedBy: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "target", entityId: "T", action: "updated", userId: "u1" }));
    expect(events()).toEqual([{ name: "crm/target.saved", data: { record_id: "T" } }]);
  });

  it("refuses a caller outside the scope and writes nothing", async () => {
    (assertCanWriteTarget as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.updateTarget(USER, "T", { email: "b@x.test" }))).toBe("forbidden");
    nothingWritten();
  });

  it("refuses a soft-deleted target like a foreign one", async () => {
    db.crm_Targets.findUnique.mockResolvedValue(null);
    expect(await code(svc.updateTarget(MANAGER, "T", { email: "b@x.test" }))).toBe("forbidden");
    expect(db.crm_Targets.findUnique).toHaveBeenCalledWith({ where: { id: "T", deletedAt: null } });
    nothingWritten();
  });

  it("runs the approval lock on the allow-listed fields; a locked campaign writes nothing", async () => {
    (assertTargetEditable as jest.Mock).mockRejectedValueOnce(new CampaignLockedError());
    await expect(svc.updateTarget(USER, "T", { email: "b@x.test", tags: [] } as never)).rejects.toBeInstanceOf(CampaignLockedError);
    expect(assertTargetEditable).toHaveBeenCalledWith(USER, "T", { email: "b@x.test" });
    nothingWritten();
  });
});

describe("deleteTarget", () => {
  it("soft-deletes with one audit row and no event", async () => {
    await svc.deleteTarget(USER, "T");
    expect(assertCanWriteTarget).toHaveBeenCalledWith(USER, "T");
    expect(updated()).toEqual({ deletedAt: expect.any(Date), deletedBy: "u1" });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "target", entityId: "T", action: "deleted", changes: null, userId: "u1" });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("refuses a caller outside the scope, and a target that is already deleted", async () => {
    (assertCanWriteTarget as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
    expect(await code(svc.deleteTarget(USER, "T"))).toBe("forbidden");
    db.crm_Targets.findUnique.mockResolvedValue(null);
    expect(await code(svc.deleteTarget(ADMIN, "T"))).toBe("forbidden");
    nothingWritten();
  });
});

describe("restoreTarget", () => {
  it("checks delete's permission, with one audit row", async () => {
    db.crm_Targets.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    await svc.restoreTarget(USER, "T");
    expect(assertCanWriteTarget).toHaveBeenCalledWith(USER, "T");
    expect(updated()).toEqual({ deletedAt: null, deletedBy: null });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "target", entityId: "T", action: "restored", changes: null, userId: "u1" });
  });

  it("lets every caller that may delete the target restore it: user, manager and admin", async () => {
    db.crm_Targets.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    for (const who of [USER, MANAGER, ADMIN]) expect(await code(svc.restoreTarget(who, "T"))).toBe("ok");
    expect(db.crm_Targets.update).toHaveBeenCalledTimes(3);
  });

  it("refuses a missing id and a target that is not deleted, with no audit row", async () => {
    expect(await code(svc.restoreTarget(ADMIN, "T"))).toBe("forbidden");
    db.crm_Targets.findUnique.mockResolvedValue(null);
    expect(await code(svc.restoreTarget(ADMIN, "missing"))).toBe("forbidden");
    nothingWritten();
  });

  it("a caller who may not delete the target is refused before any read; nothing written", async () => {
    db.crm_Targets.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    for (const who of [USER, PARTNER, MANAGER, ADMIN]) {
      (assertCanWriteTarget as jest.Mock).mockRejectedValueOnce(new AuthorizationError());
      expect(await code(svc.restoreTarget(who, "T"))).toBe("forbidden");
    }
    expect(db.crm_Targets.findUnique).not.toHaveBeenCalled();
    nothingWritten();
  });
});

describe("restoreTarget after a parallel restore won", () => {
  it("writes only while the record is still deleted; the second restore is refused with no audit row or event", async () => {
    db.crm_Targets.findUnique.mockResolvedValue({ deletedAt: new Date() });
    db.crm_Targets.update.mockRejectedValueOnce(Object.assign(new Error("P2025"), { code: "P2025" }));
    expect(await code(svc.restoreTarget(ADMIN, "T"))).toBe("forbidden");
    expect(db.crm_Targets.update.mock.calls[0][0].where).toEqual({ id: "T", deletedAt: { not: null } });
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });
});
