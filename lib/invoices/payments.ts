import { Decimal } from "decimal.js";
import type { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { UNPAID_STATUSES } from "./overdue";
import { OWED, isCovered, type OwedInvoice } from "./owed";

type Tx = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

/**
 * Two changes to the payments or credit notes of an invoice are saved one after the other. Call it before reading the invoice.
 * NO KEY: saving a credit note takes a share lock on its invoice. With a full lock, two of them would wait for each other.
 */
export async function lockInvoice(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Invoices" WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
}

/** What the recorded payments come to. Lock the invoice first, or another payment may be missing. */
export async function sumPayments(tx: Tx, invoiceId: string): Promise<Decimal> {
  const { _sum } = await tx.invoice_Payments.aggregate({ where: { invoiceId, deletedAt: null }, _sum: { amount: true } });
  return new Decimal(_sum.amount?.toString() ?? 0);
}

/**
 * Makes an invoice PAID when a credit note issued in this transaction covers what payments left open. A credit note
 * never opens an invoice again: once issued, it cannot be changed or cancelled.
 */
export async function settleByCreditNote(tx: Tx, invoiceId: string, actorId: string): Promise<void> {
  await lockInvoice(tx, invoiceId);
  const invoice = await tx.invoices.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, ...OWED } });
  if (!UNPAID_STATUSES.includes(invoice.status) || !isCovered(invoice)) return;
  await tx.invoices.update({
    where: { id: invoiceId },
    data: {
      status: "PAID",
      activity: { create: { actorId, action: "STATUS_CHANGED", meta: { from: invoice.status, to: "PAID" } } },
    },
  });
}

/**
 * The ones among these invoices that are PAID by today's rule. Older versions left them open, and a Prisma filter cannot
 * compare the balance with the sum of the credit notes.
 */
export async function coveredInvoices(tx: Pick<Tx, "invoices">, where: Prisma.InvoicesWhereInput): Promise<string[]> {
  const invoices = await tx.invoices.findMany({
    where: { AND: [where, { creditNotes: { some: OWED.creditNotes.where } }] },
    select: { id: true, ...OWED },
  });
  return invoices.filter(isCovered).map(({ id }) => id);
}

/** Adds a payment of a user or a plugin. The totals follow from the payments, the status also from the credit notes. Lock the invoice first. */
export async function recordPayment(
  tx: Tx,
  invoice: Omit<OwedInvoice, "balanceDue"> & { id: string; grandTotal: Prisma.Decimal },
  payment: Omit<Prisma.Invoice_PaymentsUncheckedCreateInput, "invoiceId">,
) {
  const { id: paymentId } = await tx.invoice_Payments.create({ data: { ...payment, invoiceId: invoice.id } });

  const newPaidTotal = await sumPayments(tx, invoice.id);
  const grandTotal = new Decimal(invoice.grandTotal.toString());
  const newBalanceDue = grandTotal.sub(newPaidTotal);
  const newStatus = isCovered({ ...invoice, balanceDue: newBalanceDue }) ? "PAID" : "PARTIALLY_PAID";

  const updated = await tx.invoices.update({
    where: { id: invoice.id },
    data: {
      paidTotal: newPaidTotal.toString(),
      balanceDue: Decimal.max(newBalanceDue, new Decimal(0)).toString(),
      status: newStatus,
      activity: {
        create: {
          actorId: payment.createdBy,
          action: "PAYMENT_ADDED",
          meta: { amount: payment.amount as number | string, method: payment.method, ...(payment.pluginId && { pluginId: payment.pluginId }) },
        },
      },
    },
  });

  return { paymentId, invoice: updated };
}
