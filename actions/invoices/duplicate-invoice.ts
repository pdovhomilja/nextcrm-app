"use server";

import { prismadb } from "@/lib/prisma";
import {
  requireAuthenticated,
  assertCanWriteAccount,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { creditedInvoice } from "@/lib/invoices/credit-note";
import { einvoiceFields } from "@/lib/invoices/einvoice";
import { canReadInvoice, type InvoiceStatus } from "@/lib/invoices/permissions";
import { serializeDecimals } from "@/lib/serialize-decimals";

export async function duplicateInvoice(invoiceId: string) {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) throw new Error("Unauthorized");
    throw e;
  }

  const source = await prismadb.invoices.findUniqueOrThrow({
    where: { id: invoiceId },
    include: {
      lineItems: { orderBy: { position: "asc" } },
      originalInvoice: { select: { id: true, type: true, number: true } },
    },
  });

  if (
    !canReadInvoice(
      { status: source.status as InvoiceStatus, createdBy: source.createdBy },
      { id: user.id, role: user.role },
    )
  ) {
    throw new Error("Forbidden");
  }

  try {
    await assertCanWriteAccount(user, source.accountId);
  } catch (e) {
    if (e instanceof AuthorizationError) throw new Error("Forbidden");
    throw e;
  }

  // Not copied: the due date and the variable symbol, which belong to the original. The new draft gets its own due
  // date from the default due days when it is issued, unless someone sets one before.
  const invoice = await prismadb.invoices.create({
    data: {
      type: source.type,
      status: "DRAFT",
      createdBy: user.id,
      accountId: source.accountId,
      seriesId: source.seriesId,
      currency: source.currency,
      publicNotes: source.publicNotes,
      internalNotes: source.internalNotes,
      pdfLanguage: source.pdfLanguage,
      bankName: source.bankName,
      bankAccount: source.bankAccount,
      iban: source.iban,
      swift: source.swift,
      // A copied credit note corrects the same invoice. The source of the copy is in its activity
      originalInvoiceId: creditedInvoice(source)?.id ?? null,
      subtotal: source.subtotal,
      discountTotal: source.discountTotal,
      vatTotal: source.vatTotal,
      grandTotal: source.grandTotal,
      balanceDue: source.grandTotal,
      lineItems: {
        create: source.lineItems.map((li) => ({
          position: li.position,
          productId: li.productId,
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
          discountPercent: li.discountPercent,
          taxRateId: li.taxRateId,
          ...einvoiceFields(li),
          lineSubtotal: li.lineSubtotal,
          lineVat: li.lineVat,
          lineTotal: li.lineTotal,
        })),
      },
      activity: {
        create: {
          actorId: user.id,
          action: "DUPLICATED",
          meta: { sourceInvoiceId: invoiceId },
        },
      },
    },
  });

  return serializeDecimals(invoice);
}
