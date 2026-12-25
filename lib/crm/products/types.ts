import { z } from "zod";
import { crm_Billing_Period, crm_Product_Status, crm_Product_Type } from "@prisma/client";

// The database enums, for the form schemas and the MCP tool schemas alike.
export const productType = z.enum(crm_Product_Type);
export const productStatus = z.enum(crm_Product_Status);
export const billingPeriod = z.enum(crm_Billing_Period);

/** Product fields a caller may set: the product forms' and the MCP tools' fields. A key left out is not touched. */
export interface ProductInput {
  name?: string;
  description?: string | null;
  sku?: string | null;
  type?: crm_Product_Type;
  status?: crm_Product_Status;
  unit_price?: number;
  unit_cost?: number | null;
  currency?: string;
  tax_rate?: number | null;
  unit?: string | null;
  unit_code?: string | null;
  is_recurring?: boolean;
  billing_period?: crm_Billing_Period | null;
  categoryId?: string | null;
}

export type ProductCreateInput = ProductInput & { name: string; type: crm_Product_Type; unit_price: number; currency: string };

/**
 * The keys of ProductInput, as a record so the compiler keeps the two in step. The service copies only
 * these keys from its input, so a caller cannot write the creator, the source, the version or deletedAt through it.
 */
const FIELDS: Record<keyof ProductInput, true> = {
  name: true, description: true, sku: true, type: true, status: true, unit_price: true, unit_cost: true,
  currency: true, tax_rate: true, unit: true, unit_code: true, is_recurring: true, billing_period: true, categoryId: true,
};
export const PRODUCT_FIELDS = Object.keys(FIELDS) as (keyof ProductInput)[];

export type ProductErrorCode = "forbidden" | "not_found" | "external" | "sku_taken" | "billing_period_required";

/** Domain error; each caller maps it to its own response. The message is the one the product form shows. */
export class ProductError extends Error {
  constructor(public readonly code: ProductErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ProductError";
  }
}
