import { z } from "zod";
import { amountText } from "@/lib/amount";

export const UpdateOpportunityLineItem = z.object({
  id: z.string(),
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional().nullable(),
  quantity: z.coerce.number().int().min(1).optional(),
  unit_price: amountText.optional(),
  discount_type: z.enum(["PERCENTAGE", "FIXED"]).optional(),
  discount_value: amountText.optional(),
  sort_order: z.coerce.number().int().optional(),
});
