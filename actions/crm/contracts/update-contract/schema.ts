import { z } from "zod";
import { amountText } from "@/lib/amount";

enum crm_Contracts_Status {
  NOTSTARTED = "NOTSTARTED",
  INPROGRESS = "INPROGRESS",
  SIGNED = "SIGNED",
}

// Not strict: zod strips unknown keys, and lib/crm/contracts/service.ts allow-lists the columns again.
export const UpdateContract = z.object({
  id: z.string(),
  v: z.number(),
  title: z.string().min(3).max(255),
  value: amountText,
  startDate: z.date(),
  endDate: z.date(),
  renewalReminderDate: z.date(),
  customerSignedDate: z.date(),
  companySignedDate: z.date(),
  description: z.string().max(255),
  status: z.nativeEnum(crm_Contracts_Status),
  account: z.string(),
  assigned_to: z.string(),
  currency: z.string().length(3).optional(),
});
