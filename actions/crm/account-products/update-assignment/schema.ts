import { z } from "zod";
import { amountText } from "@/lib/amount";

export const UpdateAssignment = z.object({
  id: z.string(),
  quantity: z.coerce.number().int().min(1).optional(),
  custom_price: amountText.optional().nullable(),
  status: z.enum(["ACTIVE", "EXPIRED", "CANCELLED", "PENDING"]).optional(),
  start_date: z.coerce.date().optional(),
  end_date: z.coerce.date().optional().nullable(),
  renewal_date: z.coerce.date().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});
