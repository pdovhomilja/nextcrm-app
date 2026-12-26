"use server";

import { prismadb } from "@/lib/prisma";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { Decimal } from "decimal.js";
import { lockInvoice, sumPayments } from "@/lib/invoices/payments";
import { UNPAID_STATUSES } from "@/lib/invoices/overdue";
import { OWED, isCovered } from "@/lib/invoices/owed";
import { serializeDecimals } from "@/lib/serialize-decimals";

/** Payments and credit notes decide these statuses. The others, as CANCELLED, were set for another reason and stay. */
const PAYMENT_STATUSES: readonly string[] = [...UNPAID_STATUSES, "PAID"];

export async function deletePayment(paymentId: string) {
  let user;
  try {
    user = await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) throw new Error("Unauthorized");
    if (e instanceof AuthorizationError) return { error: "FORBIDDEN" as const };
    throw e;
  }

  return prismadb.$transaction(async (tx) => {
    const payment = await tx.invoice_Payments.findUnique({
      where: { id: paymentId, deletedAt: null },
      select: { invoiceId: true, amount: true, pluginId: true },
    });

    if (!payment) return { error: "PAYMENT_GONE" as const };

    await lockInvoice(tx, payment.invoiceId);
    // None if another admin deleted it while this one waited
    const where = { id: paymentId, deletedAt: null };
    // The row of a plugin payment stays: without it, the plugin's next check would record the payment again
    const { count } = payment.pluginId
      ? await tx.invoice_Payments.updateMany({ where, data: { deletedAt: new Date() } })
      : await tx.invoice_Payments.deleteMany({ where });
    if (count === 0) return { error: "PAYMENT_GONE" as const };

    const invoice = await tx.invoices.findUniqueOrThrow({
      where: { id: payment.invoiceId },
      select: { grandTotal: true, status: true, ...OWED },
    });

    const newPaidTotal = await sumPayments(tx, payment.invoiceId);
    const grandTotal = new Decimal(invoice.grandTotal.toString());
    const newBalanceDue = grandTotal.sub(newPaidTotal);

    let newStatus = invoice.status;
    if (PAYMENT_STATUSES.includes(invoice.status)) {
      if (isCovered({ ...invoice, balanceDue: newBalanceDue })) {
        newStatus = "PAID";
      } else if (newPaidTotal.lte(0)) {
        // Revert to the most recent non-payment status
        // If it was PAID or PARTIALLY_PAID, go back to SENT or ISSUED
        if (invoice.status === "PAID" || invoice.status === "PARTIALLY_PAID") {
          const emails = await tx.invoice_Activity.count({
            where: { invoiceId: payment.invoiceId, action: { in: ["SENT", "EMAIL_SENT"] } },
          });
          newStatus = emails > 0 ? "SENT" : "ISSUED";
        }
      } else if (invoice.status !== "OVERDUE") {
        newStatus = "PARTIALLY_PAID";
      }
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

    return serializeDecimals(updated);
  });
}
