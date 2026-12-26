import { Decimal } from "decimal.js";
import type { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";

type Tx = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

/** Two changes to the payments of an invoice are saved one after the other. Call it before reading the invoice. */
export async function lockInvoice(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Invoices" WHERE id = ${id}::uuid FOR UPDATE`;
}

/** What the recorded payments come to. Lock the invoice first, or another payment may be missing. */
export async function sumPayments(tx: Tx, invoiceId: string): Promise<Decimal> {
  const { _sum } = await tx.invoice_Payments.aggregate({ where: { invoiceId, deletedAt: null }, _sum: { amount: true } });
  return new Decimal(_sum.amount?.toString() ?? 0);
}

/** Adds a payment of a user or a plugin. The totals and the status follow from the payments. Lock the invoice first. */
export async function recordPayment(
  tx: Tx,
  invoice: { id: string; grandTotal: Prisma.Decimal },
  payment: Omit<Prisma.Invoice_PaymentsUncheckedCreateInput, "invoiceId">,
) {
  const { id: paymentId } = await tx.invoice_Payments.create({ data: { ...payment, invoiceId: invoice.id } });

  const newPaidTotal = await sumPayments(tx, invoice.id);
  const grandTotal = new Decimal(invoice.grandTotal.toString());
  const newBalanceDue = grandTotal.sub(newPaidTotal);
  const newStatus = newBalanceDue.lte(0) ? "PAID" : "PARTIALLY_PAID";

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
