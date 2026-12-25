import { z } from "zod";
import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz";
import { createProduct, deleteProduct, updateProduct } from "@/lib/crm/products/service";
import { UNIT_CODES } from "@/lib/invoices/einvoice";
import { ProductError, billingPeriod, productStatus, productType } from "@/lib/crm/products/types";
import {
  paginationSchema,
  paginationArgs,
  listResponse,
  itemResponse,
  notFound,
  forbidden,
  conflict,
  validationError,
} from "../helpers";

// The product catalog is org-wide. Writes run in lib/crm/products/service.ts, as
// the server actions do: managers and admins only (GHSA-wv63-cq38-qg58), a
// product synced by a plugin is read-only, an SKU is unique and a recurring
// product needs a billing period.
async function mapErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof ProductError)) throw e;
    if (e.code === "forbidden") forbidden();
    if (e.code === "not_found") notFound("Product");
    if (e.code === "sku_taken") conflict(e.message);
    if (e.code === "billing_period_required") validationError(e.message);
    throw new Error(e.message);
  }
}

const createSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  sku: z.string().optional(),
  type: productType,
  unit_price: z.number().min(0),
  unit_cost: z.number().min(0).optional(),
  currency: z.string().length(3),
  tax_rate: z.number().min(0).max(100).optional(),
  unit: z.string().optional(),
  unit_code: z.enum(UNIT_CODES).optional().describe("Unit for e-invoices, UN/ECE Recommendation 20 code"),
  is_recurring: z.boolean().optional(),
  billing_period: billingPeriod.optional(),
  categoryId: z.string().uuid().optional(),
});

// A blank SKU means no SKU, as in the product form: stored as null, so it never collides with another blank one.
const blankSkuAsNull = <T extends { sku?: string | null }>(args: T): T => (args.sku === "" ? { ...args, sku: null } : args);

const updateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
  type: productType.optional(),
  status: productStatus.optional(),
  unit_price: z.number().min(0).optional(),
  unit_cost: z.number().min(0).nullable().optional(),
  currency: z.string().length(3).optional(),
  tax_rate: z.number().min(0).max(100).nullable().optional(),
  unit: z.string().nullable().optional(),
  unit_code: z.enum(UNIT_CODES).nullable().optional().describe("Unit for e-invoices, UN/ECE Recommendation 20 code"),
  is_recurring: z.boolean().optional(),
  billing_period: billingPeriod.nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
});

export const crmProductTools = [
  {
    name: "crm_list_products",
    description: "List CRM products (org-wide catalog)",
    schema: z.object({
      status: productStatus.optional(),
      ...paginationSchema,
    }),
    async handler(
      args: { status?: string; limit: number; offset: number },
      _userId: string
    ) {
      const where = {
        deletedAt: null,
        ...(args.status && { status: args.status as any }),
      };
      const [data, total] = await Promise.all([
        prismadb.crm_Products.findMany({
          where,
          ...paginationArgs(args),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          include: { category: true },
        }),
        prismadb.crm_Products.count({ where }),
      ]);
      return listResponse(data, total, args.offset);
    },
  },
  {
    name: "crm_get_product",
    description: "Get a single CRM product by ID",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string) {
      const product = await prismadb.crm_Products.findFirst({
        where: { id: args.id, deletedAt: null },
        include: { category: true },
      });
      if (!product) notFound("Product");
      return itemResponse(product);
    },
  },
  {
    name: "crm_create_product",
    description: "Create a new CRM product",
    schema: createSchema,
    async handler(args: z.infer<typeof createSchema>, _userId: string, user: AuthzUser) {
      return itemResponse(await mapErrors(() => createProduct(user, blankSkuAsNull(args))));
    },
  },
  {
    name: "crm_update_product",
    description: "Update an existing CRM product by ID. A field left out is not changed; null clears an optional field",
    schema: updateSchema,
    async handler(args: z.infer<typeof updateSchema>, _userId: string, user: AuthzUser) {
      const { id, ...fields } = args;
      return itemResponse(await mapErrors(() => updateProduct(user, id, blankSkuAsNull(fields))));
    },
  },
  {
    name: "crm_delete_product",
    description: "Soft-delete a CRM product: sets deletedAt and keeps its status (it is not set to ARCHIVED)",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string, user: AuthzUser) {
      const product = await mapErrors(() => deleteProduct(user, args.id));
      return itemResponse({ id: product.id, status: product.status, deletedAt: product.deletedAt });
    },
  },
];
