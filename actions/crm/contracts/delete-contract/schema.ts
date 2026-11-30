import { z } from "zod";

// Not strict: zod strips unknown keys, and lib/crm/contracts/service.ts allow-lists the columns again.
export const DeleteContract = z.object({
  id: z.string(),
});
