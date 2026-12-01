jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    crm_AuditLog: { findMany: jest.fn(), count: jest.fn() },
    crm_Contacts: { findMany: jest.fn() },
    crm_Targets: { findMany: jest.fn() },
    crm_TargetLists: { findMany: jest.fn() },
    crm_Products: { findMany: jest.fn() },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { getAuditLogAdmin } from "../get-audit-log-admin";

const gs = getSession as jest.MockedFunction<typeof getSession>;
const fu = prismadb.users.findUnique as jest.MockedFunction<typeof prismadb.users.findUnique>;
const auditFm = (prismadb as any).crm_AuditLog.findMany as jest.Mock;
const contactsFm = (prismadb as any).crm_Contacts.findMany as jest.Mock;
const targetsFm = (prismadb as any).crm_Targets.findMany as jest.Mock;
const targetListsFm = (prismadb as any).crm_TargetLists.findMany as jest.Mock;
const productsFm = (prismadb as any).crm_Products.findMany as jest.Mock;
const auditCount = (prismadb as any).crm_AuditLog.count as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe("getAuditLogAdmin role guard", () => {
  it("returns Unauthorized when not authenticated", async () => {
    gs.mockResolvedValue(null as any);
    const r = await getAuditLogAdmin();
    expect(r).toEqual({ error: "Unauthorized" });
    expect(auditFm).not.toHaveBeenCalled();
  });

  it("returns Forbidden when user is not admin", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "user" } as any);
    const r = await getAuditLogAdmin();
    expect(r).toEqual({ error: "Forbidden" });
    expect(auditFm).not.toHaveBeenCalled();
  });

  it("returns audit log data for admin", async () => {
    gs.mockResolvedValue({ user: { id: "a" } } as any);
    fu.mockResolvedValue({ id: "a", role: "admin" } as any);
    auditFm.mockResolvedValue([{ id: "e1" }]);
    auditCount.mockResolvedValue(1);
    const r = await getAuditLogAdmin();
    expect(r).toEqual({ data: [{ id: "e1", restored: null }], total: 1, page: 1, totalPages: 1 });
    expect(auditFm).toHaveBeenCalledTimes(1);
  });

  // crm#629: a deleted row reads its restored state from the later restored row, or the live record.
  it("marks a deleted row restored when the record is live, and keeps Restore when it is archived", async () => {
    gs.mockResolvedValue({ user: { id: "a" } } as any);
    fu.mockResolvedValue({ id: "a", role: "admin" } as any);
    const at = new Date("2026-11-29T12:00:00Z");
    auditFm
      .mockResolvedValueOnce([
        { id: "e1", action: "deleted", entityType: "contact", entityId: "c1", createdAt: new Date("2026-11-29T10:00:00Z") },
        { id: "e2", action: "deleted", entityType: "contact", entityId: "c2", createdAt: new Date("2026-11-29T10:00:00Z") },
      ])
      .mockResolvedValueOnce([{ entityType: "contact", entityId: "c1", createdAt: at, user: { name: "Bob" } }]);
    auditCount.mockResolvedValue(2);
    contactsFm.mockResolvedValue([{ id: "c1" }]);
    const r = (await getAuditLogAdmin()) as any;
    expect(r.data[0].restored).toEqual({ at, by: "Bob" });
    expect(r.data[1].restored).toBeNull();
    expect(contactsFm).toHaveBeenCalledWith({ where: { id: { in: ["c1", "c2"] }, deletedAt: null }, select: { id: true } });
  });

  it("marks a deleted target and target list restored when the record is live", async () => {
    gs.mockResolvedValue({ user: { id: "a" } } as any);
    fu.mockResolvedValue({ id: "a", role: "admin" } as any);
    const when = new Date("2026-11-29T10:00:00Z");
    auditFm
      .mockResolvedValueOnce([
        { id: "e1", action: "deleted", entityType: "target", entityId: "t1", createdAt: when },
        { id: "e2", action: "deleted", entityType: "target_list", entityId: "tl1", createdAt: when },
      ])
      .mockResolvedValueOnce([]);
    auditCount.mockResolvedValue(2);
    targetsFm.mockResolvedValue([{ id: "t1" }]);
    targetListsFm.mockResolvedValue([{ id: "tl1" }]);
    const r = (await getAuditLogAdmin()) as any;
    expect(r.data.map((e: any) => e.restored)).toEqual([{ at: null, by: null }, { at: null, by: null }]);
    expect(targetsFm).toHaveBeenCalledWith({ where: { id: { in: ["t1"] }, deletedAt: null }, select: { id: true } });
    expect(targetListsFm).toHaveBeenCalledWith({ where: { id: { in: ["tl1"] }, deletedAt: null }, select: { id: true } });
  });

  it("marks a deleted product restored when the product is live", async () => {
    gs.mockResolvedValue({ user: { id: "a" } } as any);
    fu.mockResolvedValue({ id: "a", role: "admin" } as any);
    const when = new Date("2026-11-29T10:00:00Z");
    auditFm
      .mockResolvedValueOnce([{ id: "e1", action: "deleted", entityType: "product", entityId: "p1", createdAt: when }])
      .mockResolvedValueOnce([]);
    auditCount.mockResolvedValue(1);
    productsFm.mockResolvedValue([{ id: "p1" }]);
    const r = (await getAuditLogAdmin()) as any;
    expect(r.data[0].restored).toEqual({ at: null, by: null });
    expect(productsFm).toHaveBeenCalledWith({ where: { id: { in: ["p1"] }, deletedAt: null }, select: { id: true } });
  });

  // Filtering on entityType lets Postgres use the (entityType, entityId, createdAt) index.
  it("looks up later restored rows by the page's entity types and ids", async () => {
    gs.mockResolvedValue({ user: { id: "a" } } as any);
    fu.mockResolvedValue({ id: "a", role: "admin" } as any);
    const when = new Date("2026-11-29T10:00:00Z");
    auditFm
      .mockResolvedValueOnce([
        { id: "e1", action: "deleted", entityType: "contact", entityId: "c1", createdAt: when },
        { id: "e2", action: "deleted", entityType: "target", entityId: "t1", createdAt: when },
        { id: "e3", action: "deleted", entityType: "contact", entityId: "c2", createdAt: when },
        { id: "e4", action: "updated", entityType: "lead", entityId: "l1", createdAt: when },
      ])
      .mockResolvedValueOnce([]);
    auditCount.mockResolvedValue(4);
    contactsFm.mockResolvedValue([]);
    targetsFm.mockResolvedValue([]);
    await getAuditLogAdmin();
    expect(auditFm.mock.calls[1][0].where).toEqual({
      action: "restored",
      entityType: { in: ["contact", "target"] },
      entityId: { in: ["c1", "t1", "c2"] },
    });
  });
});

