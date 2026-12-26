import { z } from "zod";
import { UNIT_CODES, VAT_CATEGORIES, VATEX_CODE } from "@/lib/invoices/einvoice";
import { PDF_LANGUAGES } from "@/lib/invoices/pdf/i18n";
import { SCHEDULE_FREQUENCIES } from "@/lib/invoices/schedule-dates";

/* ------------------------------------------------------------------ */
/*  Shared constants                                                   */
/* ------------------------------------------------------------------ */

export const INVOICE_STATUSES = [
  "DRAFT", "ISSUED", "SENT", "PARTIALLY_PAID", "PAID",
  "OVERDUE", "CANCELLED", "DISPUTED", "REFUNDED", "WRITTEN_OFF",
] as const;

export const INVOICE_TYPES = ["INVOICE", "CREDIT_NOTE", "PROFORMA"] as const;

/* ------------------------------------------------------------------ */
/*  Line item schema                                                   */
/* ------------------------------------------------------------------ */

export const vatTreatmentSchema = z.object({
  vatCategory: z.enum(VAT_CATEGORIES).optional().nullable(),
  exemptionReason: z.string().optional().nullable(),
  vatexCode: z.string().max(40).regex(VATEX_CODE).optional().nullable(),
});

export const lineItemInputSchema = z.object({
  position: z.number().int().min(0),
  productId: z.string().uuid().optional().nullable(),
  description: z.string().min(1, "Description is required"),
  quantity: z.number().positive("Quantity must be positive"),
  unitPrice: z.number().min(0, "Unit price must be >= 0"),
  discountPercent: z.number().min(0).max(100).default(0),
  taxRateId: z.string().uuid().optional().nullable(),
  unitCode: z.enum(UNIT_CODES).optional().nullable(),
  ...vatTreatmentSchema.shape,
});

export type LineItemInput = z.infer<typeof lineItemInputSchema>;

/* ------------------------------------------------------------------ */
/*  Create invoice schema                                              */
/* ------------------------------------------------------------------ */

export const createInvoiceSchema = z.object({
  type: z.enum(INVOICE_TYPES).default("INVOICE"),
  accountId: z.string().uuid("Invalid account ID"),
  seriesId: z.string().uuid().optional().nullable(),
  currency: z.string().length(3, "Currency must be a 3-letter code"),
  issueDate: z.coerce.date().optional().nullable(),
  taxableSupplyDate: z.coerce.date().optional().nullable(),
  dueDate: z.coerce.date().optional().nullable(),
  bankName: z.string().optional().nullable(),
  bankAccount: z.string().optional().nullable(),
  iban: z.string().optional().nullable(),
  swift: z.string().optional().nullable(),
  variableSymbol: z.string().optional().nullable(),
  publicNotes: z.string().optional().nullable(),
  internalNotes: z.string().optional().nullable(),
  pdfLanguage: z.enum(PDF_LANGUAGES).optional().nullable(),
  lineItems: z.array(lineItemInputSchema).min(1, "At least one line item is required"),
  originalInvoiceId: z.string().uuid().optional().nullable(),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

/* ------------------------------------------------------------------ */
/*  Update invoice schema (partial — only for DRAFT)                   */
/* ------------------------------------------------------------------ */

export const updateInvoiceSchema = z.object({
  type: z.enum(INVOICE_TYPES).optional(),
  accountId: z.string().uuid().optional(),
  seriesId: z.string().uuid().optional().nullable(),
  currency: z.string().length(3).optional(),
  issueDate: z.coerce.date().optional().nullable(),
  taxableSupplyDate: z.coerce.date().optional().nullable(),
  dueDate: z.coerce.date().optional().nullable(),
  bankName: z.string().optional().nullable(),
  bankAccount: z.string().optional().nullable(),
  iban: z.string().optional().nullable(),
  swift: z.string().optional().nullable(),
  variableSymbol: z.string().optional().nullable(),
  publicNotes: z.string().optional().nullable(),
  internalNotes: z.string().optional().nullable(),
  pdfLanguage: z.enum(PDF_LANGUAGES).optional().nullable(),
  lineItems: z.array(lineItemInputSchema).min(1).optional(),
  originalInvoiceId: z.string().uuid().optional().nullable(),
});

export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;

/* ------------------------------------------------------------------ */
/*  Issue invoice schema                                               */
/* ------------------------------------------------------------------ */

export const issueInvoiceSchema = z.object({
  invoiceId: z.string().uuid(),
  issueDate: z.coerce.date().optional(),
  dueDate: z.coerce.date().optional(),
  taxableSupplyDate: z.coerce.date().optional(),
});

export type IssueInvoiceInput = z.infer<typeof issueInvoiceSchema>;

/* ------------------------------------------------------------------ */
/*  Add payment schema                                                 */
/* ------------------------------------------------------------------ */

export const addPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.number().positive("Payment amount must be positive"),
  paidAt: z.coerce.date(),
  method: z.string().min(1, "Payment method is required"),
  reference: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});

export type AddPaymentInput = z.infer<typeof addPaymentSchema>;

/* ------------------------------------------------------------------ */
/*  Invoice schedule schemas                                           */
/* ------------------------------------------------------------------ */

/** A calendar day as YYYY-MM-DD, kept as UTC midnight. */
const calendarDay = z.iso
  .date()
  .refine((day) => day >= "2000-01-01" && day <= "2199-12-31", "Date out of range")
  .transform((day) => new Date(`${day}T00:00:00Z`));

export const exportEInvoicesSchema = z.object({ from: calendarDay, to: calendarDay, format: z.enum(["ubl", "isdoc"]) });

/** The account cannot be changed later, so only creating takes it. */
const scheduleFields = z.object({
  seriesId: z.string().uuid().optional().nullable(),
  currency: z.string().length(3, "Currency must be a 3-letter code"),
  frequency: z.enum(SCHEDULE_FREQUENCIES),
  startDate: calendarDay,
  endDate: calendarDay.nullable().default(null),
  publicNotes: z.string().optional().nullable(),
  internalNotes: z.string().optional().nullable(),
  lineItems: z.array(lineItemInputSchema).min(1, "At least one line item is required"),
});

const endsAfterStart = ({ startDate, endDate }: { startDate: Date; endDate: Date | null }) =>
  endDate === null || endDate >= startDate;

export const createInvoiceScheduleSchema = scheduleFields
  .extend({ accountId: z.string().uuid("Invalid account ID") })
  .refine(endsAfterStart, "The end date is before the start date");

export const updateInvoiceScheduleSchema = scheduleFields
  // The choice and the day (Prague) the form was showing: the server works out itself which dates were missed.
  // Without a choice they get their drafts
  .extend({ skipMissed: z.boolean().default(false), formDay: calendarDay.optional() })
  .refine(endsAfterStart, "The end date is before the start date")
  // Going by the day of the save instead could skip the very date that the form showed as the next one
  .refine(({ skipMissed, formDay }) => !skipMissed || formDay, "Skipping needs the day the form was showing");
