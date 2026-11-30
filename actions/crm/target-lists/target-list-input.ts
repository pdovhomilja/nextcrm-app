import { z } from "zod";

// The fields the target list forms send. Strict: a server action takes whatever the
// client posts, its TypeScript parameter type does not exist at runtime.
const targetListFieldsSchema = z.strictObject({
  name: z.string().optional(),
  description: z.string().optional(),
  status: z.boolean().optional(),
});

export const createTargetListSchema = targetListFieldsSchema.omit({ status: true }).extend({
  targetIds: z.array(z.string()).optional(),
});

export const updateTargetListSchema = targetListFieldsSchema.extend({ id: z.string() });
