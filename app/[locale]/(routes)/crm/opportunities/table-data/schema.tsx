import { z } from "zod";

// We're keeping a simple non-relational schema here.
// IRL, you will have a schema for your data models.
export const opportunitySchema = z.object({
  //TODO: fix all the types and nullable
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  next_step: z.string().nullable(),
  // Nullable in the DB — deals created via target conversion have no close date yet.
  close_date: z.date().nullable(),
  status: z.string().nullable(),
  budget: z.union([z.number(), z.bigint()]).nullable().transform((val) =>
    typeof val === 'bigint' ? Number(val) : val
  ),
  expected_revenue: z.union([z.number(), z.bigint()]).nullable().transform((val) =>
    typeof val === 'bigint' ? Number(val) : val
  ),
  currency: z.string().nullable().optional(),
  assigned_account: z.object({}).optional().nullable(),
  sales_stage: z.string().nullable().optional(),
  assigned_sales_stage: z.object({ name: z.string() }).optional().nullable(),
  // Empty for deals that entered their stage before the date was recorded.
  stage_entered_at: z.date().nullable().optional(),
  assigned_to_user: z.object({}).optional().nullable(),
});

export type Opportunity = z.infer<typeof opportunitySchema>;
