"use server";

import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { Decimal } from "decimal.js";
import { addPaymentSchema } from "@/types/invoice";
import { lockInvoice, sumPayments } from "@/lib/invoices/payments";
import { canAddPayment, type InvoiceStatus } from "@/lib/invoices/permissions";
import { mapLegacyRole } from "@/lib/authz";
import { serializeDecimals } from "@/lib/serialize-decimals";

export async function addPayment(raw: unknown) {
  const user = await getUser();
  const input = addPaymentSchema.parse(raw);

  return prismadb.$transaction(async (tx) => {
    await lockInvoice(tx, input.invoiceId);
    const invoice = await tx.invoices.findUniqueOrThrow({
      where: { id: input.invoiceId },
      select: { status: true, createdBy: true, grandTotal: true },
    });

    if (
      !canAddPayment(
        { status: invoice.status as InvoiceStatus, createdBy: invoice.createdBy },
        { id: user.id, role: mapLegacyRole(user.role) }
      )
    ) {
      throw new Error("Cannot add payment to this invoice");
    }

    await tx.invoice_Payments.create({
      data: {
        invoiceId: input.invoiceId,
        amount: input.amount,
        paidAt: input.paidAt,
        method: input.method,
        reference: input.reference ?? null,
        note: input.note ?? null,
        createdBy: user.id,
      },
    });

    const newPaidTotal = await sumPayments(tx, input.invoiceId);
    const grandTotal = new Decimal(invoice.grandTotal.toString());
    const newBalanceDue = grandTotal.sub(newPaidTotal);
    const newStatus = newBalanceDue.lte(0) ? "PAID" : "PARTIALLY_PAID";

    const updated = await tx.invoices.update({
      where: { id: input.invoiceId },
      data: {
        paidTotal: newPaidTotal.toString(),
        balanceDue: Decimal.max(newBalanceDue, new Decimal(0)).toString(),
        status: newStatus,
        activity: {
          create: {
            actorId: user.id,
            action: "PAYMENT_ADDED",
            meta: { amount: input.amount, method: input.method },
          },
        },
      },
    });

    return serializeDecimals(updated);
  });
}
