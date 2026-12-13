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
// Delete and restore send crm/product.saved too (the row carries deletedAt), as a
// plugin's soft delete or restore through the data API does; there is no
// crm/product.deleted. The CSV import keeps its own action (bulk createMany, no second caller).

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
  if (!row || row.deletedAt) throw notFound();
  assertWritable(row);
  return row;
}

const skuTaken = (sku: string) => new ProductError("sku_taken", `A product with SKU "${sku}" already exists`);

async function assertSkuFree(sku: string) {
  const taken = await prismadb.crm_Products.findUnique({ where: { sku } });
  if (taken) throw skuTaken(sku);
}

// The write repeats the checks in its where, so a row that changed after them (P2025)
// gets the check's error, and a SKU taken in between (P2002) is sku_taken, not a raw Prisma error.
// The only other unique key (source, externalRef) is not writable here.
async function write<T>(run: () => Promise<T>, onChanged?: ProductError, sku?: string | null): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "P2025" && onChanged) throw onChanged;
    if (code === "P2002" && sku) throw skuTaken(sku);
    throw e;
  }
}

const LIVE_CRM = { source: "CRM", deletedAt: null } as const;
const notFound = () => new ProductError("not_found", "Product not found");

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
  const product = await write(() => prismadb.crm_Products.create({
    data: {
      ...data,
      status: data.status ?? "DRAFT",
      is_recurring: data.is_recurring ?? false,
      ...(data.is_recurring && { billing_period }),
      createdBy: user.id,
      updatedBy: user.id,
    },
  }), undefined, data.sku);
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
  const product = await write(() => prismadb.crm_Products.update({
    where: { id, ...LIVE_CRM },
    data: {
      ...data,
      ...(data.billing_period !== undefined && { billing_period: recurring ? data.billing_period : null }),
      updatedBy: user.id,
      v: { increment: 1 },
    },
  }), notFound(), data.sku);
  const changes = diffObjects(before as Record<string, unknown>, product as Record<string, unknown>);
  await writeAuditLog({ entityType: "product", entityId: id, action: "updated", changes, userId: user.id });
  emitSaved(id);
  return product;
}

/** Soft delete, then crm/product.saved. */
export async function deleteProduct(user: AuthzUser, id: string) {
  assertCanManage(user);
  await liveProduct(id);
  const product = await write(
    () => prismadb.crm_Products.update({ where: { id, ...LIVE_CRM }, data: { deletedAt: new Date(), deletedBy: user.id } }),
    notFound(),
  );
  await writeAuditLog({ entityType: "product", entityId: id, action: "deleted", changes: null, userId: user.id });
  emitSaved(id);
  return product;
}

// restoreProduct's permission, also read by the archived-record page: whoever passes may see the archived
// product and restore it. Refused for a missing id, a live product and an external one too.
async function assertCanRestoreProduct(user: AuthzUser, id: string) {
  assertCanManage(user);
  const row = await prismadb.crm_Products.findUnique({ where: { id }, select: { deletedAt: true, source: true } });
  if (!row?.deletedAt) throw new ProductError("forbidden");
  assertWritable(row);
}

/** True when restoreProduct would let this user restore this product: a manager or admin, on an archived CRM product. */
export async function canRestoreProduct(user: AuthzUser, id: string): Promise<boolean> {
  try {
    await assertCanRestoreProduct(user, id);
    return true;
  } catch (e) {
    if (e instanceof ProductError) return false;
    throw e;
  }
}

/**
 * The same permission as deleteProduct (manager or admin), and only a deleted CRM product: a missing id or a live
 * product is refused and writes no audit row.
 */
export async function restoreProduct(user: AuthzUser, id: string) {
  await assertCanRestoreProduct(user, id);
  const product = await write(
    () => prismadb.crm_Products.update({ where: { id, source: "CRM", deletedAt: { not: null } }, data: { deletedAt: null, deletedBy: null } }),
    new ProductError("forbidden"),
  );
  await writeAuditLog({ entityType: "product", entityId: id, action: "restored", changes: null, userId: user.id });
  emitSaved(id);
  return product;
}
