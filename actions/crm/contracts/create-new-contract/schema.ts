import { z } from "zod";

// Not strict: zod strips unknown keys, and lib/crm/contracts/service.ts allow-lists the columns again.
export const CreateNewContract = z.object({
  title: z.string().min(3).max(255),
  value: z.string(),
  startDate: z.date(),
  endDate: z.date(),
  renewalReminderDate: z.date(),
  customerSignedDate: z.date(),
  companySignedDate: z.date(),
  description: z.string().max(255),
  account: z.string(),
  assigned_to: z.string(),
  currency: z.string().length(3).optional(),
});
