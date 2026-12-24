"use server";

import { prismadb } from "@/lib/prisma";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { Decimal } from "decimal.js";
import { lockInvoice, sumPayments } from "@/lib/invoices/payments";

export async function deletePayment(paymentId: string) {
  let user;
  try {
    user = await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) throw new Error("Unauthorized");
    if (e instanceof AuthorizationError) throw new Error("Only admins can delete payments");
    throw e;
  }

  return prismadb.$transaction(async (tx) => {
    const payment = await tx.invoice_Payments.findUniqueOrThrow({
      where: { id: paymentId },
      select: { invoiceId: true, amount: true },
    });

    await lockInvoice(tx, payment.invoiceId);
    await tx.invoice_Payments.delete({ where: { id: paymentId } });

    const invoice = await tx.invoices.findUniqueOrThrow({
      where: { id: payment.invoiceId },
      select: { grandTotal: true, status: true },
    });

    const newPaidTotal = await sumPayments(tx, payment.invoiceId);
    const grandTotal = new Decimal(invoice.grandTotal.toString());
    const newBalanceDue = grandTotal.sub(newPaidTotal);

    let newStatus = invoice.status;
    if (newPaidTotal.lte(0)) {
      // Revert to the most recent non-payment status
      // If it was PAID or PARTIALLY_PAID, go back to SENT or ISSUED
      if (invoice.status === "PAID" || invoice.status === "PARTIALLY_PAID") {
        newStatus = "ISSUED";
      }
    } else if (newBalanceDue.gt(0)) {
      newStatus = "PARTIALLY_PAID";
    }

    const updated = await tx.invoices.update({
      where: { id: payment.invoiceId },
      data: {
        paidTotal: newPaidTotal.toString(),
        balanceDue: Decimal.max(newBalanceDue, new Decimal(0)).toString(),
        status: newStatus,
        activity: {
          create: {
            actorId: user.id,
            action: "PAYMENT_DELETED",
            meta: { paymentId, amount: payment.amount.toString() },
          },
        },
      },
    });

    return updated;
  });
}
