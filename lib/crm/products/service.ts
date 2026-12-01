import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz/session";
import { AuthorizationError } from "@/lib/authz/errors";
import { assertProductWritable } from "@/lib/authz/scopes/products";
import { writeAuditLog, diffObjects } from "@/lib/audit-log";
import { inngest } from "@/inngest/client";
import { PRODUCT_FIELDS, ProductError, type ProductCreateInput, type ProductInput } from "./types";

// Product writes for every caller: server actions and MCP tools. The catalog is
// org-wide and only managers and admins write it; a product synced by a plugin
// (source EXTERNAL) is read-only. The SKU and billing period rules, the audit
// log and crm/product.saved live here; revalidatePath stays in the actions.
// There is no crm/product.deleted: reads filter deletedAt. The CSV import keeps
// its own action (bulk createMany, no second caller).

const BILLING_PERIOD_REQUIRED = "Billing period is required for recurring products";

function assertCanManage(user: AuthzUser) {
  if (user.role !== "manager" && user.role !== "admin") throw new ProductError("forbidden");
}

function assertWritable(row: { source: string }) {
  try { assertProductWritable(row); } catch (e) { if (e instanceof AuthorizationError) throw new ProductError("external", e.message); throw e; }
}

// A missing or soft-deleted product is not found; an external one is refused.
async function liveProduct(id: string) {
  const row = await prismadb.crm_Products.findUnique({ where: { id } });
  if (!row || row.deletedAt) throw new ProductError("not_found", "Product not found");
  assertWritable(row);
  return row;
}

async function assertSkuFree(sku: string) {
  const taken = await prismadb.crm_Products.findUnique({ where: { sku } });
  if (taken) throw new ProductError("sku_taken", `A product with SKU "${sku}" already exists`);
}

// Only the columns in ProductInput, whatever else the caller sent.
function fields(input: ProductInput): ProductInput {
  const out: Record<string, unknown> = {};
  for (const key of PRODUCT_FIELDS) if (key in input) out[key] = input[key];
  return out as ProductInput;
}

function emitSaved(productId: string) {
  void inngest.send({ name: "crm/product.saved", data: { record_id: productId } });
}

/** A new product is a draft unless the caller sets a status; only a recurring product keeps a billing period. */
export async function createProduct(user: AuthzUser, input: ProductCreateInput) {
  assertCanManage(user);
  const { billing_period, ...data } = fields(input) as ProductCreateInput;
  if (data.is_recurring && !billing_period) throw new ProductError("billing_period_required", BILLING_PERIOD_REQUIRED);
  if (data.sku) await assertSkuFree(data.sku);
  const product = await prismadb.crm_Products.create({
    data: {
      ...data,
      status: data.status ?? "DRAFT",
      is_recurring: data.is_recurring ?? false,
      ...(data.is_recurring && { billing_period }),
      createdBy: user.id,
      updatedBy: user.id,
    },
  });
  await writeAuditLog({ entityType: "product", entityId: product.id, action: "created", changes: null, userId: user.id });
  emitSaved(product.id);
  return product;
}

/** A recurring product needs a billing period; one that stops being recurring loses it when a period is sent. */
export async function updateProduct(user: AuthzUser, id: string, input: ProductInput) {
  assertCanManage(user);
  const before = await liveProduct(id);
  const data = fields(input);
  if (data.sku && data.sku !== before.sku) await assertSkuFree(data.sku);
  const recurring = data.is_recurring ?? before.is_recurring;
  const period = data.billing_period !== undefined ? data.billing_period : before.billing_period;
  if (recurring && !period) throw new ProductError("billing_period_required", BILLING_PERIOD_REQUIRED);
  const product = await prismadb.crm_Products.update({
    where: { id },
    data: {
      ...data,
      ...(data.billing_period !== undefined && { billing_period: recurring ? data.billing_period : null }),
      updatedBy: user.id,
      v: { increment: 1 },
    },
  });
  const changes = diffObjects(before as Record<string, unknown>, product as Record<string, unknown>);
  await writeAuditLog({ entityType: "product", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return product;
}

/** Soft delete. No event: reads filter deletedAt. */
export async function deleteProduct(user: AuthzUser, id: string) {
  assertCanManage(user);
  await liveProduct(id);
  const product = await prismadb.crm_Products.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: user.id } });
  await writeAuditLog({ entityType: "product", entityId: id, action: "deleted", changes: null, userId: user.id });
  return product;
}

/** Admin only, and only a deleted CRM product: a missing id or a live product is refused and writes no audit row. */
export async function restoreProduct(user: AuthzUser, id: string) {
  if (user.role !== "admin") throw new ProductError("forbidden");
  const row = await prismadb.crm_Products.findUnique({ where: { id }, select: { deletedAt: true, source: true } });
  if (!row?.deletedAt) throw new ProductError("forbidden");
  assertWritable(row);
  const product = await prismadb.crm_Products.update({ where: { id }, data: { deletedAt: null, deletedBy: null } });
  await writeAuditLog({ entityType: "product", entityId: id, action: "restored", changes: null, userId: user.id });
  return product;
}
