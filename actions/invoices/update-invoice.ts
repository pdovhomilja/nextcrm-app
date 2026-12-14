"use server";

import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { Decimal } from "decimal.js";
import { computeInvoiceTotals, computeLineTotal } from "@/lib/invoices/totals";
import { updateInvoiceSchema } from "@/types/invoice";
import { canEditInvoice } from "@/lib/invoices/permissions";
import {
  mapLegacyRole,
  assertCanWriteAccount,
  AuthorizationError,
} from "@/lib/authz";
import { serializeDecimals } from "@/lib/serialize-decimals";

export async function updateInvoice(invoiceId: string, raw: unknown) {
  const user = await getUser();
  const input = updateInvoiceSchema.parse(raw);

  const existing = await prismadb.invoices.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { status: true, createdBy: true, paidTotal: true },
  });

  if (
    !canEditInvoice(
      { status: "DRAFT", createdBy: existing.createdBy },
      { id: user.id, role: mapLegacyRole(user.role) }
    )
  ) {
    throw new Error("Cannot edit this invoice");
  }
  if (existing.status !== "DRAFT") return { error: "NOT_DRAFT" as const };

  if ("accountId" in (input as Record<string, unknown>) && (input as { accountId?: string }).accountId) {
    try {
      await assertCanWriteAccount(
        { id: user.id, role: mapLegacyRole(user.role) },
        (input as { accountId: string }).accountId,
      );
    } catch (e) {
      if (e instanceof AuthorizationError) throw new Error("Forbidden");
      throw e;
    }
  }

  // If lineItems provided, recompute totals
  if (input.lineItems) {
    const taxRates = await prismadb.invoice_TaxRates.findMany({
      where: {
        id: {
          in: input.lineItems
            .map((l) => l.taxRateId)
            .filter(Boolean) as string[],
        },
      },
    });
    const rateMap = new Map(
      taxRates.map((t) => [t.id, new Decimal(t.rate.toString())])
    );

    const lineInputs = input.lineItems.map((l) => ({
      quantity: new Decimal(l.quantity),
      unitPrice: new Decimal(l.unitPrice),
      discountPercent: new Decimal(l.discountPercent),
      taxRate: l.taxRateId
        ? (rateMap.get(l.taxRateId) ?? new Decimal(0))
        : new Decimal(0),
    }));
    const totals = computeInvoiceTotals(lineInputs);

    return prismadb.$transaction(async (tx) => {
      // Delete existing line items
      await tx.invoice_LineItems.deleteMany({ where: { invoiceId } });

      // Update invoice with new totals and recreate line items
      const updated = await tx.invoices.update({
        where: { id: invoiceId, status: "DRAFT" },
        data: {
          ...buildUpdateData(input),
          subtotal: totals.subtotal.toString(),
          discountTotal: totals.discountTotal.toString(),
          vatTotal: totals.vatTotal.toString(),
          grandTotal: totals.grandTotal.toString(),
          balanceDue: totals.grandTotal
            .minus(new Decimal(existing.paidTotal?.toString() ?? "0"))
            .toString(),
          lineItems: {
            create: input.lineItems!.map((l, i) => {
              const lt = computeLineTotal(lineInputs[i]);
              return {
                position: l.position ?? i,
                productId: l.productId ?? null,
                description: l.description,
                quantity: l.quantity,
                unitPrice: l.unitPrice,
                discountPercent: l.discountPercent,
                taxRateId: l.taxRateId ?? null,
                lineSubtotal: lt.lineSubtotal.toString(),
                lineVat: lt.lineVat.toString(),
                lineTotal: lt.lineTotal.toString(),
              };
            }),
          },
          activity: {
            create: { actorId: user.id, action: "UPDATED" },
          },
        },
      });

      return serializeDecimals(updated);
    }).catch(notDraft);
  }

  // No line items change — simple field update
  const updated = await prismadb.invoices.update({
    where: { id: invoiceId, status: "DRAFT" },
    data: {
      ...buildUpdateData(input),
      activity: {
        create: { actorId: user.id, action: "UPDATED" },
      },
    },
  }).catch(notDraft);

  return "error" in updated ? updated : serializeDecimals(updated);
}

// The writes repeat the draft check in their where, so an invoice issued or cancelled meanwhile
// stays as it is (P2025)
function notDraft(e: unknown) {
  if ((e as { code?: string }).code === "P2025") return { error: "NOT_DRAFT" as const };
  throw e;
}

function buildUpdateData(input: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  const fields = [
    "accountId",
    "currency",
    "issueDate",
    "taxableSupplyDate",
    "dueDate",
    "bankName",
    "bankAccount",
    "iban",
    "swift",
    "variableSymbol",
    "publicNotes",
    "internalNotes",
    "pdfLanguage",
  ] as const;
  for (const f of fields) {
    if (f in input) {
      data[f] = input[f] ?? null;
    }
  }
  return data;
}
