// Rules the product service enforces for every caller: manager/admin only,
// soft-deleted and externally managed products, the SKU and billing period
// rules, the column allow-list, the audit row and crm/product.saved (also on
// delete and restore), and admin-only restore.

jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(async () => undefined), diffObjects: jest.fn(() => []) }));
jest.mock("@/lib/prisma", () => ({
  prismadb: { crm_Products: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() } },
}));

import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import * as svc from "@/lib/crm/products/service";
import { ProductError } from "@/lib/crm/products/types";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const USER = { id: "u1", role: "user" as const };
const ADMIN = { id: "a1", role: "admin" as const };
const MANAGER = { id: "m1", role: "manager" as const };
const NEW = { name: "Widget", type: "PRODUCT" as const, unit_price: 10, currency: "USD" };
const STORED = {
  id: "P", name: "Widget", sku: "W-1", source: "CRM", is_recurring: false, billing_period: null, deletedAt: null as Date | null,
};
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof ProductError ? e.code : e));
const created = () => db.crm_Products.create.mock.calls[0][0].data;
const updated = () => db.crm_Products.update.mock.calls[0][0].data;
const events = () => (inngest.send as jest.Mock).mock.calls.map(([e]) => e);
const prismaError = (code: string) => Object.assign(new Error(code), { code });
const writeWhere = () => db.crm_Products.update.mock.calls[0][0].where;
const sentAfterWrite = () =>
  (inngest.send as jest.Mock).mock.invocationCallOrder[0] > db.crm_Products.update.mock.invocationCallOrder[0];
const nothingWritten = () => {
  expect(db.crm_Products.create).not.toHaveBeenCalled();
  expect(db.crm_Products.update).not.toHaveBeenCalled();
  expect(writeAuditLog).not.toHaveBeenCalled();
  expect(inngest.send).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  db.crm_Products.create.mockImplementation(async ({ data }) => ({ id: "P", ...data }));
  db.crm_Products.update.mockImplementation(async ({ data }) => ({ ...STORED, ...data }));
  db.crm_Products.findUnique.mockImplementation(async ({ where }) => (where.sku ? null : STORED));
});

describe("createProduct", () => {
  it("writes the caller as creator with the defaults, then one audit row and crm/product.saved", async () => {
    await svc.createProduct(MANAGER, NEW);
    expect(created()).toEqual({ ...NEW, status: "DRAFT", is_recurring: false, createdBy: "m1", updatedBy: "m1" });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "product", entityId: "P", action: "created", changes: null, userId: "m1" });
    expect(events()).toEqual([{ name: "crm/product.saved", data: { record_id: "P" } }]);
  });

  it("writes only the allow-listed columns, whatever else the caller sent", async () => {
    const input = { ...NEW, createdBy: "other", deletedAt: null, source: "EXTERNAL", externalRef: "x", v: 7, id: "X" };
    await svc.createProduct(ADMIN, input as never);
    expect(created()).toEqual({ ...NEW, status: "DRAFT", is_recurring: false, createdBy: "a1", updatedBy: "a1" });
  });

  it("drops the billing period of a product that is not recurring", async () => {
    await svc.createProduct(MANAGER, { ...NEW, billing_period: "MONTHLY" });
    expect(created()).not.toHaveProperty("billing_period");
  });

  it("refuses a user, a recurring product without a billing period and a taken SKU", async () => {
    await expect(code(svc.createProduct(USER, NEW))).resolves.toBe("forbidden");
    await expect(code(svc.createProduct(MANAGER, { ...NEW, is_recurring: true }))).resolves.toBe("billing_period_required");
    db.crm_Products.findUnique.mockResolvedValue(STORED);
    await expect(code(svc.createProduct(MANAGER, { ...NEW, sku: "W-1" }))).resolves.toBe("sku_taken");
    nothingWritten();
  });
});

describe("updateProduct", () => {
  it("writes the allow-listed fields, bumps the version, then an audit diff and crm/product.saved", async () => {
    await svc.updateProduct(MANAGER, "P", { name: "Renamed", updatedBy: "x", deletedAt: null } as never);
    expect(updated()).toEqual({ name: "Renamed", updatedBy: "m1", v: { increment: 1 } });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "product", entityId: "P", action: "updated", changes: [], userId: "m1" });
    expect(events()).toEqual([{ name: "crm/product.saved", data: { record_id: "P" } }]);
  });

  it("clears the billing period when the product stops being recurring", async () => {
    db.crm_Products.findUnique.mockResolvedValue({ ...STORED, is_recurring: true, billing_period: "MONTHLY" });
    await svc.updateProduct(MANAGER, "P", { is_recurring: false, billing_period: "MONTHLY" });
    expect(updated()).toMatchObject({ is_recurring: false, billing_period: null });
  });

  it("refuses a user, a missing, deleted or external product, a taken SKU and a recurring product without a period", async () => {
    await expect(code(svc.updateProduct(USER, "P", { name: "x" }))).resolves.toBe("forbidden");
    db.crm_Products.findUnique.mockResolvedValueOnce(null);
    await expect(code(svc.updateProduct(MANAGER, "P", { name: "x" }))).resolves.toBe("not_found");
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, deletedAt: new Date() });
    await expect(code(svc.updateProduct(MANAGER, "P", { name: "x" }))).resolves.toBe("not_found");
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, source: "EXTERNAL" });
    await expect(code(svc.updateProduct(MANAGER, "P", { name: "x" }))).resolves.toBe("external");
    await expect(code(svc.updateProduct(MANAGER, "P", { is_recurring: true }))).resolves.toBe("billing_period_required");
    db.crm_Products.findUnique.mockResolvedValue({ ...STORED, id: "Q" });
    await expect(code(svc.updateProduct(MANAGER, "P", { sku: "W-2" }))).resolves.toBe("sku_taken");
    nothingWritten();
  });

  it("does not look up the SKU when the stored one is re-sent", async () => {
    await svc.updateProduct(MANAGER, "P", { sku: "W-1" });
    expect(db.crm_Products.findUnique).toHaveBeenCalledTimes(1);
  });
});

describe("deleteProduct", () => {
  it("soft-deletes with one audit row, then crm/product.saved once", async () => {
    await svc.deleteProduct(MANAGER, "P");
    expect(updated()).toEqual({ deletedAt: expect.any(Date), deletedBy: "m1" });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "product", entityId: "P", action: "deleted", changes: null, userId: "m1" });
    expect(events()).toEqual([{ name: "crm/product.saved", data: { record_id: "P" } }]);
    expect(sentAfterWrite()).toBe(true);
  });

  it("refuses a user, a deleted product and an external product", async () => {
    await expect(code(svc.deleteProduct(USER, "P"))).resolves.toBe("forbidden");
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, deletedAt: new Date() });
    await expect(code(svc.deleteProduct(MANAGER, "P"))).resolves.toBe("not_found");
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, source: "EXTERNAL" });
    await expect(code(svc.deleteProduct(MANAGER, "P"))).resolves.toBe("external");
    nothingWritten();
  });
});

describe("restoreProduct", () => {
  it("restores a deleted product for a manager, like delete, with one audit row", async () => {
    db.crm_Products.findUnique.mockResolvedValue({ ...STORED, deletedAt: new Date() });
    await svc.restoreProduct(MANAGER, "P");
    expect(updated()).toEqual({ deletedAt: null, deletedBy: null });
    expect(writeAuditLog).toHaveBeenCalledWith({ entityType: "product", entityId: "P", action: "restored", changes: null, userId: "m1" });
    expect(events()).toEqual([{ name: "crm/product.saved", data: { record_id: "P" } }]);
    expect(sentAfterWrite()).toBe(true);
  });

  it("refuses a user before any read (delete needs a manager), and a missing, live or external product", async () => {
    await expect(code(svc.restoreProduct(USER, "P"))).resolves.toBe("forbidden");
    expect(db.crm_Products.findUnique).not.toHaveBeenCalled();
    db.crm_Products.findUnique.mockResolvedValueOnce(null);
    await expect(code(svc.restoreProduct(ADMIN, "P"))).resolves.toBe("forbidden");
    await expect(code(svc.restoreProduct(ADMIN, "P"))).resolves.toBe("forbidden");
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, deletedAt: new Date(), source: "EXTERNAL" });
    await expect(code(svc.restoreProduct(ADMIN, "P"))).resolves.toBe("external");
    nothingWritten();
  });
});

// The checks above read the row first; the write repeats them in its where, so
// a row that changed in between (deleted, restored, taken over by a plugin) is
// refused instead of written. A concurrent duplicate SKU is refused the same way.
describe("conditional writes", () => {
  it("update and delete write only a live CRM product, restore only a deleted one", async () => {
    await svc.updateProduct(MANAGER, "P", { name: "x" });
    expect(writeWhere()).toEqual({ id: "P", source: "CRM", deletedAt: null });
    jest.clearAllMocks();
    await svc.deleteProduct(MANAGER, "P");
    expect(writeWhere()).toEqual({ id: "P", source: "CRM", deletedAt: null });
    jest.clearAllMocks();
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, deletedAt: new Date() });
    await svc.restoreProduct(ADMIN, "P");
    expect(writeWhere()).toEqual({ id: "P", source: "CRM", deletedAt: { not: null } });
  });

  it("a row that changed after the check gives the check's error and no audit row", async () => {
    db.crm_Products.update.mockRejectedValue(prismaError("P2025"));
    await expect(code(svc.updateProduct(MANAGER, "P", { name: "x" }))).resolves.toBe("not_found");
    await expect(code(svc.deleteProduct(MANAGER, "P"))).resolves.toBe("not_found");
    db.crm_Products.findUnique.mockResolvedValueOnce({ ...STORED, deletedAt: new Date() });
    await expect(code(svc.restoreProduct(ADMIN, "P"))).resolves.toBe("forbidden");
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("a SKU taken between the check and the write is sku_taken, with the form's message", async () => {
    db.crm_Products.create.mockRejectedValue(prismaError("P2002"));
    await expect(svc.createProduct(MANAGER, { ...NEW, sku: "W-9" })).rejects.toMatchObject({ code: "sku_taken", message: 'A product with SKU "W-9" already exists' });
    db.crm_Products.update.mockRejectedValue(prismaError("P2002"));
    await expect(code(svc.updateProduct(MANAGER, "P", { sku: "W-9" }))).resolves.toBe("sku_taken");
    expect(writeAuditLog).not.toHaveBeenCalled();
  });
});
