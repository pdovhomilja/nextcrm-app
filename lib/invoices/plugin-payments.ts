import { Decimal } from "decimal.js";
import { Prisma } from "@prisma/client";
import { PaymentRefusedError, type InvoicePaymentInput, type InvoicePaymentResult } from "@nextcrm/plugin-sdk";
import { prismadb } from "@/lib/prisma";
import { isUuidString } from "@/lib/authz/ids";
import { lockInvoice, recordPayment } from "./payments";
import { takesPluginPayment } from "./permissions";

export async function pluginRecordPayment(pluginId: string, input: InvoicePaymentInput): Promise<InvoicePaymentResult> {
  const amount = new Decimal(input.amount);
  if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) throw new Error(`Invalid payment amount: ${input.amount}`);
  if (!input.externalId) throw new Error("A payment needs an externalId");
  // The id comes from the gateway, where anything can be written
  if (!isUuidString(input.invoiceId)) throw new PaymentRefusedError("not_found", `Invoice not found: ${input.invoiceId}`);

  try {
    return await prismadb.$transaction(async (tx) => {
      await lockInvoice(tx, input.invoiceId);
      const invoice = await tx.invoices.findUnique({
        where: { id: input.invoiceId },
        select: { id: true, type: true, status: true, currency: true, grandTotal: true, paidTotal: true },
      });
      if (!invoice) throw new PaymentRefusedError("not_found", `Invoice not found: ${input.invoiceId}`);
      if (invoice.currency !== input.currency) {
        throw new PaymentRefusedError("wrong_currency", `The payment is in ${input.currency}, the invoice in ${invoice.currency}`);
      }
      const overpaid = (paidTotal: Prisma.Decimal) =>
        Decimal.max(new Decimal(paidTotal.toString()).sub(invoice.grandTotal.toString()), 0).toFixed(2);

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
