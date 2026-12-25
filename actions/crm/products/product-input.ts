import { z } from "zod";
import { amountText } from "@/lib/amount";
import { UNIT_CODES } from "@/lib/invoices/einvoice";
import { billingPeriod, productStatus, productType } from "@/lib/crm/products/types";

// The fields the product forms send. Strict: a server action takes whatever the
// client posts, its TypeScript parameter type does not exist at runtime. Prices
// arrive as the form's strings; amountText makes them plain decimals and the
// actions turn them into numbers.
const productFields = z.strictObject({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  sku: z.string().max(100).optional(),
  type: productType,
  status: productStatus,
  unit_price: amountText,
  unit_cost: amountText.optional(),
  currency: z.string().length(3),
  tax_rate: amountText.optional(),
  unit: z.string().max(50).optional(),
  unit_code: z.enum(UNIT_CODES).optional().nullable(),
  is_recurring: z.boolean(),
  billing_period: billingPeriod.optional(),
  categoryId: z.string().optional(),
});

export const CreateProduct = productFields.extend({
  status: productStatus.default("DRAFT"),
  is_recurring: z.boolean().default(false),
});

// No defaults here: a key the edit form leaves out is not touched.
export const UpdateProduct = productFields.partial().extend({
  id: z.string(),
  billing_period: billingPeriod.optional().nullable(),
  categoryId: z.string().optional().nullable(),
});
