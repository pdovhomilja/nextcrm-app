"use server";

import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { addPaymentSchema } from "@/types/invoice";
import { lockInvoice, recordPayment } from "@/lib/invoices/payments";
import { OWED } from "@/lib/invoices/owed";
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
      select: { id: true, status: true, createdBy: true, grandTotal: true, ...OWED },
    });

    if (
      !canAddPayment(
        { status: invoice.status as InvoiceStatus, createdBy: invoice.createdBy },
        { id: user.id, role: mapLegacyRole(user.role) }
      )
    ) {
      throw new Error("Cannot add payment to this invoice");
    }

    const { invoice: updated } = await recordPayment(tx, invoice, {
      amount: input.amount,
      paidAt: input.paidAt,
      method: input.method,
      reference: input.reference ?? null,
      note: input.note ?? null,
      createdBy: user.id,
    });

    return serializeDecimals(updated);
  });
}
