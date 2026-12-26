import { Decimal } from "decimal.js";
import { Prisma } from "@prisma/client";
import { PaymentRefusedError, type InvoicePaymentInput, type InvoicePaymentResult, type InvoiceRecord } from "@nextcrm/plugin-sdk";
import { prismadb } from "@/lib/prisma";
import { isUuidString } from "@/lib/authz/ids";
import { OWED, amountOverpaid, amountOwed } from "./owed";
import { lockInvoice, recordPayment, sumPayments } from "./payments";
import { takesPluginPayment } from "./permissions";

/** The stored fields a plugin can read of an invoice and filter on. No lines, notes, bank details or customer address. */
export const INVOICE_FIELDS = {
  id: true, number: true, type: true, status: true, accountId: true, currency: true,
  grandTotal: true, paidTotal: true, balanceDue: true, dueDate: true,
} satisfies Record<Exclude<keyof InvoiceRecord, "amountOwed">, true>;

export const INVOICE_SELECT = { ...INVOICE_FIELDS, ...OWED } satisfies Prisma.InvoicesSelect;

export function invoiceRecord({ creditNotes, ...row }: Prisma.InvoicesGetPayload<{ select: typeof INVOICE_SELECT }>): InvoiceRecord {
  const owed = takesPluginPayment(row) ? amountOwed({ ...row, creditNotes }) : null;
  return {
    ...row,
    grandTotal: row.grandTotal.toFixed(2),
    paidTotal: row.paidTotal.toFixed(2),
    balanceDue: row.balanceDue.toFixed(2),
    amountOwed: owed?.toFixed(2) ?? null,
  };
}

/** The largest amount the columns of an invoice and a payment hold */
const MAX_AMOUNT = new Decimal("999999999999.99");
const DAY_MS = 86_400_000;

const isText = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" && value.length <= 255 && !/[\u0000-\u001f\u007f-\u009f]/.test(value);

/** What is wrong with input that can never be recorded. It comes from the gateway, so the types promise nothing. */
function inputProblem({ amount, externalId, method, paidAt }: InvoicePaymentInput): string | null {
  if (!/^\d+(\.\d{1,2})?$/.test(String(amount))) return `Invalid payment amount: ${amount}`;
  if (new Decimal(amount).lte(0) || MAX_AMOUNT.lt(amount)) return `Invalid payment amount: ${amount}`;
  if (!isText(externalId)) return "Invalid externalId";
  if (!isText(method)) return "Invalid payment method";
  const at = paidAt instanceof Date ? paidAt.getTime() : NaN;
  if (!(at >= Date.UTC(2000, 0) && at <= Date.now() + DAY_MS)) return `Invalid payment date: ${paidAt}`;
  return null;
}

export async function pluginRecordPayment(pluginId: string, input: InvoicePaymentInput): Promise<InvoicePaymentResult> {
  const problem = inputProblem(input);
  if (problem) throw new PaymentRefusedError("invalid_input", problem);
  const amount = new Decimal(input.amount);
  // The id comes from the gateway, where anything can be written
  if (!isUuidString(input.invoiceId)) throw new PaymentRefusedError("not_found", `Invoice not found: ${input.invoiceId}`);

  try {
    return await prismadb.$transaction(async (tx) => {
      await lockInvoice(tx, input.invoiceId);
      const invoice = await tx.invoices.findUnique({
        where: { id: input.invoiceId },
        select: { id: true, type: true, status: true, grandTotal: true, paidTotal: true, ...OWED },
      });
      if (!invoice) throw new PaymentRefusedError("not_found", `Invoice not found: ${input.invoiceId}`);
      if (invoice.currency !== input.currency) {
        throw new PaymentRefusedError("wrong_currency", `The payment is in ${input.currency}, the invoice in ${invoice.currency}`);
      }
      const overpaid = (paidTotal: Prisma.Decimal) => amountOverpaid({ ...invoice, paidTotal })?.toFixed(2) ?? null;

      const known = await tx.invoice_Payments.findUnique({
        where: { pluginId_externalId: { pluginId, externalId: input.externalId } },
      });
      if (known) {
        if (known.invoiceId !== invoice.id || !amount.eq(known.amount.toString())) throw externalIdUsed(input);
        return { status: known.deletedAt ? "deleted" : "already_recorded", paymentId: known.id, overpaid: overpaid(invoice.paidTotal) };
      }

      if (!takesPluginPayment(invoice)) {
        throw new PaymentRefusedError("not_payable", `A ${invoice.status} ${invoice.type} takes no payment`);
      }
      if ((await sumPayments(tx, invoice.id)).add(amount).gt(MAX_AMOUNT)) {
        throw new PaymentRefusedError("invalid_input", "The payments would come to more than an invoice can hold");
      }
      const added = await recordPayment(tx, invoice, {
        amount: amount.toFixed(2),
        paidAt: input.paidAt,
        method: input.method,
        pluginId,
        externalId: input.externalId,
      });
      return { status: "recorded", paymentId: added.paymentId, overpaid: overpaid(added.invoice.paidTotal) };
    });
  } catch (e) {
    // The lock is per invoice: at the same moment, the same number was recorded on another one
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw externalIdUsed(input);
    throw e;
  }
}

const externalIdUsed = ({ externalId }: InvoicePaymentInput) =>
  new PaymentRefusedError("external_id_used", `Payment ${externalId} is already recorded for another invoice or amount`);
