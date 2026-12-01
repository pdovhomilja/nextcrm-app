import { z } from "zod";

// The fields the product forms send. Strict: a server action takes whatever the
// client posts, its TypeScript parameter type does not exist at runtime. Prices
// arrive as the form's strings; the actions turn them into numbers.
export const CreateProduct = z.strictObject({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  sku: z.string().max(100).optional(),
  type: z.enum(["PRODUCT", "SERVICE"]),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).default("DRAFT"),
  unit_price: z.string(),
  unit_cost: z.string().optional(),
  currency: z.string().length(3),
  tax_rate: z.string().optional(),
  unit: z.string().max(50).optional(),
  is_recurring: z.boolean().default(false),
  billing_period: z.enum(["MONTHLY", "QUARTERLY", "ANNUALLY", "ONE_TIME"]).optional(),
  categoryId: z.string().optional(),
});

export const UpdateProduct = z.strictObject({
  id: z.string(),
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  sku: z.string().max(100).optional(),
  type: z.enum(["PRODUCT", "SERVICE"]).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
  unit_price: z.string().optional(),
  unit_cost: z.string().optional(),
  currency: z.string().length(3).optional(),
  tax_rate: z.string().optional(),
  unit: z.string().max(50).optional(),
  is_recurring: z.boolean().optional(),
  billing_period: z.enum(["MONTHLY", "QUARTERLY", "ANNUALLY", "ONE_TIME"]).optional().nullable(),
  categoryId: z.string().optional().nullable(),
});
