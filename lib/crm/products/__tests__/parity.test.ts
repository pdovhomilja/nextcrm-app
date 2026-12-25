// The server actions and the MCP tools are two doors to the same product
// service, so each operation must pass the same role rule and leave the same
// side effects: written columns, audit row and Inngest event. Prisma and
// Inngest are mocked; the authz checks, the diff and the service run for real.

jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({
  ...jest.requireActual("@/lib/audit-log"),
  writeAuditLog: jest.fn(async () => undefined),
}));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    crm_Products: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { createProduct } from "@/actions/crm/products/create-product";
import { updateProduct } from "@/actions/crm/products/update-product";
import { deleteProduct } from "@/actions/crm/products/delete-product";
import { restoreProduct } from "@/actions/crm/products/restore-product";
import { crmProductTools } from "@/lib/mcp/tools/crm-products";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const USER = { id: "11111111-1111-4111-8111-111111111111", role: "user" as const };
const BOSS = { id: "55555555-5555-4555-8555-555555555555", role: "manager" as const };
const ADMIN = { id: "66666666-6666-4666-8666-666666666666", role: "admin" as const };
const PR = "33333333-3333-4333-8333-333333333333";
const CAT = "22222222-2222-4222-8222-222222222222";
const STORED = {
  id: PR, v: 0, name: "Widget", description: null, sku: "W-1", type: "PRODUCT", status: "ACTIVE",
  unit_price: 10, unit_cost: null, currency: "USD", tax_rate: null, unit: null, is_recurring: false,
  billing_period: null, categoryId: null, source: "CRM", externalRef: null, createdBy: BOSS.id, updatedBy: null,
  deletedAt: null as Date | null, deletedBy: null,
};

type Caller = { id: string; role: "user" | "manager" | "admin" };
type Row = Record<string, unknown>;
let stored: Row = {};

const defined = (data: Row) => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));

const mcp = (name: string, args: unknown, user: Caller = BOSS) => {
  const tool = crmProductTools.find((t) => t.name === name)!;
  return (tool.handler as any)(tool.schema.parse(args), user.id, user);
};

function signIn(user: Caller) {
  (getSession as jest.Mock).mockResolvedValue({ user: { id: user.id, role: user.role } });
  db.users.findUnique.mockResolvedValue({ id: user.id, role: user.role });
}

function sideEffects() {
  return {
    audit: (writeAuditLog as jest.Mock).mock.calls.map(([p]) => p),
    events: (inngest.send as jest.Mock).mock.calls.map(([e]) => e),
  };
}
const writes = () => [...db.crm_Products.create.mock.calls, ...db.crm_Products.update.mock.calls].map(([a]) => a.data);

beforeEach(() => {
  jest.clearAllMocks();
  signIn(BOSS);
  stored = { ...STORED };
  const find = async ({ where }: { where: Row }) =>
    Object.entries(where).every(([k, v]) => k === "deletedAt" ? (stored.deletedAt ?? null) === v : stored[k] === v) ? stored : null;
  db.crm_Products.findUnique.mockImplementation(find);
  db.crm_Products.findFirst.mockImplementation(find);
  db.crm_Products.create.mockImplementation(async ({ data }) => ({ ...STORED, ...defined(data), id: PR }));
  db.crm_Products.update.mockImplementation(async ({ data }) => ({ ...stored, ...defined(data), v: 1 }));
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

it("create: the same columns, one audit row and crm/product.saved", async () => {
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => createProduct({ name: "Gadget", type: "SERVICE", unit_price: "12.5", currency: "EUR", status: "DRAFT", is_recurring: true, billing_period: "MONTHLY", unit_code: "HUR", categoryId: CAT }),
    () => mcp("crm_create_product", { name: "Gadget", type: "SERVICE", unit_price: 12.5, currency: "EUR", is_recurring: true, billing_period: "MONTHLY", unit_code: "HUR", categoryId: CAT }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "product", entityId: PR, action: "created", changes: null, userId: BOSS.id }],
    events: [{ name: "crm/product.saved", data: { record_id: PR } }],
  });
  expect(mcpWrite).toEqual(actionWrite);
  expect(actionWrite[0]).toEqual({
    name: "Gadget", type: "SERVICE", unit_price: 12.5, currency: "EUR", status: "DRAFT", is_recurring: true,
    billing_period: "MONTHLY", unit_code: "HUR", categoryId: CAT, createdBy: BOSS.id, updatedBy: BOSS.id,
  });
});

it("update: the same columns, an audit diff of what changed and crm/product.saved", async () => {
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => updateProduct({ id: PR, name: "Renamed", unit_price: "11", unit_code: "DAY" }),
    () => mcp("crm_update_product", { id: PR, name: "Renamed", unit_price: 11, unit_code: "DAY" }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{
      entityType: "product", entityId: PR, action: "updated", userId: BOSS.id,
      changes: [{ field: "name", old: "Widget", new: "Renamed" }, { field: "unit_price", old: 10, new: 11 }, { field: "unit_code", old: null, new: "DAY" }],
    }],
    events: [{ name: "crm/product.saved", data: { record_id: PR } }],
  });
  expect(mcpWrite).toEqual(actionWrite);
  expect(actionWrite[0]).toEqual({ name: "Renamed", unit_price: 11, unit_code: "DAY", updatedBy: BOSS.id, v: { increment: 1 } });
});

it("update: an emptied optional text field is cleared (null), as create leaves it unset", async () => {
  await updateProduct({ id: PR, description: "", sku: "", unit: "", unit_cost: "", tax_rate: "", categoryId: "" });
  expect(writes()[0]).toEqual({
    description: null, sku: null, unit: null, unit_cost: null, tax_rate: null, categoryId: null,
    updatedBy: BOSS.id, v: { increment: 1 },
  });
});

it("MCP update: an explicit null clears an optional field, as an emptied form field does", async () => {
  const cleared = { description: null, sku: null, unit: null, unit_cost: null, tax_rate: null, categoryId: null };
  const { actionWrite, mcpWrite } = await both(
    () => updateProduct({ id: PR, description: "", sku: "", unit: "", unit_cost: "", tax_rate: "", categoryId: "" }),
    () => mcp("crm_update_product", { id: PR, ...cleared }),
  );
  expect(mcpWrite).toEqual(actionWrite);
  expect(mcpWrite[0]).toEqual({ ...cleared, updatedBy: BOSS.id, v: { increment: 1 } });
});

it("MCP update: null clears the billing period of a product that stops being recurring", async () => {
  stored = { ...STORED, is_recurring: true, billing_period: "MONTHLY" };
  await mcp("crm_update_product", { id: PR, is_recurring: false, billing_period: null });
  expect(writes()[0]).toEqual({ is_recurring: false, billing_period: null, updatedBy: BOSS.id, v: { increment: 1 } });
});

it("action update: the billing period is cleared when the product stops being recurring", async () => {
  stored = { ...STORED, is_recurring: true, billing_period: "MONTHLY" };
  await expect(updateProduct({ id: PR, is_recurring: false, billing_period: null })).resolves.not.toHaveProperty("error");
  expect(writes()[0]).toEqual({ is_recurring: false, billing_period: null, updatedBy: BOSS.id, v: { increment: 1 } });
});

it("MCP: a blank SKU is stored as null, as the form does, so it never collides with another blank one", async () => {
  await mcp("crm_create_product", { name: "Gadget", type: "PRODUCT", unit_price: 1, currency: "USD", sku: "" });
  await mcp("crm_update_product", { id: PR, sku: "" });
  expect(writes().map((w) => w.sku)).toEqual([null, null]);
  jest.clearAllMocks();
  await createProduct({ name: "Gadget", type: "PRODUCT", unit_price: "1", currency: "USD", status: "DRAFT", is_recurring: false, sku: "" });
  expect(writes()[0].sku ?? null).toBeNull();
});

it("MCP update: a field the caller leaves out is not touched", async () => {
  stored = { ...STORED, description: "Kept", unit: "pcs", unit_cost: 4, tax_rate: 21, categoryId: CAT };
  await mcp("crm_update_product", { id: PR, name: "Renamed" });
  expect(writes()[0]).toEqual({ name: "Renamed", updatedBy: BOSS.id, v: { increment: 1 } });
});

it("delete: the same soft delete, one audit row, then crm/product.saved", async () => {
  const { fromAction, fromMcp, actionWrite, mcpWrite } = await both(
    () => deleteProduct(PR),
    () => mcp("crm_delete_product", { id: PR }),
  );
  expect(fromMcp).toEqual(fromAction);
  expect(fromAction).toEqual({
    audit: [{ entityType: "product", entityId: PR, action: "deleted", changes: null, userId: BOSS.id }],
    events: [{ name: "crm/product.saved", data: { record_id: PR } }],
  });
  for (const row of [actionWrite[0], mcpWrite[0]]) expect(row).toEqual({ deletedAt: expect.any(Date), deletedBy: BOSS.id });
});

it("MCP delete answers with the kept status and the deletedAt it set", async () => {
  const res = await mcp("crm_delete_product", { id: PR });
  expect(res).toEqual({ data: { id: PR, status: "ACTIVE", deletedAt: expect.any(Date) } });
});

it("a user is refused on both paths and nothing is written", async () => {
  signIn(USER);
  await expect(createProduct({ name: "x", type: "PRODUCT", unit_price: "1", currency: "USD", status: "DRAFT", is_recurring: false })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_create_product", { name: "x", type: "PRODUCT", unit_price: 1, currency: "USD" }, USER)).rejects.toThrow("FORBIDDEN");
  await expect(updateProduct({ id: PR, name: "x" })).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_update_product", { id: PR, name: "x" }, USER)).rejects.toThrow("FORBIDDEN");
  await expect(deleteProduct(PR)).resolves.toEqual({ error: "Forbidden" });
  await expect(mcp("crm_delete_product", { id: PR }, USER)).rejects.toThrow("FORBIDDEN");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("a soft-deleted product is refused on both paths", async () => {
  stored = { ...STORED, deletedAt: new Date() };
  await expect(updateProduct({ id: PR, name: "x" })).resolves.toEqual({ error: "Product not found" });
  await expect(mcp("crm_update_product", { id: PR, name: "x" })).rejects.toThrow("NOT_FOUND");
  await expect(deleteProduct(PR)).resolves.toEqual({ error: "Product not found" });
  await expect(mcp("crm_delete_product", { id: PR })).rejects.toThrow("NOT_FOUND");
  await expect(mcp("crm_get_product", { id: PR })).rejects.toThrow("NOT_FOUND");
  expect(writes()).toEqual([]);
  expect(sideEffects()).toEqual({ audit: [], events: [] });
});

it("an externally managed product is read-only on both paths", async () => {
  stored = { ...STORED, source: "EXTERNAL" };
  const message = "Managed by an external system";
  await expect(updateProduct({ id: PR, name: "x" })).resolves.toEqual({ error: message });
  await expect(mcp("crm_update_product", { id: PR, name: "x" })).rejects.toThrow(message);
  await expect(deleteProduct(PR)).resolves.toEqual({ error: message });
  await expect(mcp("crm_delete_product", { id: PR })).rejects.toThrow(message);
  expect(writes()).toEqual([]);
});

it("a taken SKU and a recurring product without a billing period are refused on both paths", async () => {
  const sku = { name: "x", type: "PRODUCT" as const, currency: "USD", sku: "W-1", status: "DRAFT" as const, is_recurring: false };
  await expect(createProduct({ ...sku, unit_price: "1" })).resolves.toEqual({ error: 'A product with SKU "W-1" already exists' });
  await expect(mcp("crm_create_product", { ...sku, unit_price: 1 })).rejects.toThrow('A product with SKU "W-1" already exists');
  const recurring = { name: "x", type: "PRODUCT" as const, currency: "USD", is_recurring: true, status: "DRAFT" as const };
  await expect(createProduct({ ...recurring, unit_price: "1" })).resolves.toEqual({ error: "Billing period is required for recurring products" });
  await expect(mcp("crm_create_product", { ...recurring, unit_price: 1 })).rejects.toThrow("Billing period is required");
  await expect(mcp("crm_update_product", { id: PR, is_recurring: true })).rejects.toThrow("Billing period is required");
  expect(writes()).toEqual([]);
});

it("the create form schema rejects unknown fields too", async () => {
  const res = await createProduct({ name: "x", type: "PRODUCT", unit_price: "1", currency: "USD", status: "DRAFT", is_recurring: false, source: "EXTERNAL" } as never);
  expect(res).toHaveProperty("fieldErrors");
  expect(writes()).toEqual([]);
});

it("the form schema rejects unknown fields; neither path writes a column outside the allow-list", async () => {
  const extra = { createdBy: USER.id, deletedAt: null, source: "EXTERNAL", v: 99 };
  const res = await updateProduct({ id: PR, name: "New", ...extra } as never);
  expect(res).toHaveProperty("fieldErrors");
  expect(res).not.toHaveProperty("data");
  expect(writes()).toEqual([]);
  await mcp("crm_update_product", { id: PR, name: "New", ...extra });
  for (const row of writes()) for (const key of ["createdBy", "deletedAt", "source"]) expect(row).not.toHaveProperty(key);
  expect(writes()[0].v).toEqual({ increment: 1 });
});

it("restore: manager or admin like delete, a deleted product only, one audit row and crm/product.saved", async () => {
  stored = { ...STORED, deletedAt: new Date() };
  signIn(USER);
  await expect(restoreProduct(PR)).resolves.toEqual({ error: "Forbidden" });
  expect(writes()).toEqual([]);
  signIn(BOSS);
  await expect(restoreProduct(PR)).resolves.toEqual({ success: true });
  expect(sideEffects()).toEqual({
    audit: [{ entityType: "product", entityId: PR, action: "restored", changes: null, userId: BOSS.id }],
    events: [{ name: "crm/product.saved", data: { record_id: PR } }],
  });
  jest.clearAllMocks();
  stored = { ...STORED };
  await expect(restoreProduct(PR)).resolves.toEqual({ error: "Forbidden" });
  await expect(restoreProduct("44444444-4444-4444-8444-444444444444")).resolves.toEqual({ error: "Forbidden" });
  expect(writes()).toEqual([]);
});
