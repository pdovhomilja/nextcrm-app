"use server";

import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { Decimal } from "decimal.js";
import { vatProblem, vatTreatment } from "@/lib/invoices/einvoice";
import { computeInvoiceTotals, computeLineTotal } from "@/lib/invoices/totals";
import { canIssueInvoice } from "@/lib/invoices/permissions";
import { mapLegacyRole } from "@/lib/authz";
import { creditedInvoice } from "@/lib/invoices/credit-note";
import { settleByCreditNote } from "@/lib/invoices/payments";
import { consumeNextNumber } from "@/lib/invoices/numbering";
import { fetchFxRate } from "@/lib/invoices/fx";
import { issueInvoiceSchema } from "@/types/invoice";
import { invoicePdfLanguage } from "@/lib/invoices/pdf/i18n";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { getInvoiceLogo, uploadInvoicePdf } from "@/lib/invoices/storage";
import { buildInvoicePdfData } from "@/lib/invoices/pdf/build-pdf-data";
import { serializeDecimals } from "@/lib/serialize-decimals";
import { formatInAppTimeZone } from "@/i18n/time-zone";

/**
 * Postgres refused the transaction because another one changed what it read: P2034, from raw SQL P2010, or at commit
 * straight from the driver.
 */
function isWriteConflict(err: unknown): boolean {
  type Cause = { cause?: { kind?: string } };
  const e = err as (Cause & { code?: string; meta?: { driverAdapterError?: Cause } }) | null;
  return e?.code === "P2034" || (e?.meta?.driverAdapterError ?? e)?.cause?.kind === "TransactionWriteConflict";
}

export async function issueInvoice(raw: unknown) {
  const user = await getUser();
  const input = issueInvoiceSchema.parse(raw);

  // Read invoice and settings outside the transaction to avoid holding locks during network calls
  const invoice = await prismadb.invoices.findUniqueOrThrow({
    where: { id: input.invoiceId },
    include: {
      lineItems: { include: { taxRate: true }, orderBy: { position: "asc" } },
      account: true,
    },
  });

  if (
    !canIssueInvoice(
      { status: "DRAFT", createdBy: invoice.createdBy },
      { id: user.id, role: mapLegacyRole(user.role) }
    )
  ) {
    throw new Error("Cannot issue this invoice");
  }
  if (invoice.status !== "DRAFT") return { error: "NOT_DRAFT" as const };

  if (invoice.lineItems.length === 0) {
    throw new Error("Invoice must have at least one line item");
  }

  // Deleting a tax rate empties it on the lines of drafts. A line saved without a rate has no VAT
  if (invoice.lineItems.some((li) => !li.taxRateId && !new Decimal(li.lineVat.toString()).isZero())) {
    return { error: "TAX_RATE_DELETED" as const };
  }

  // The VAT category the line would be issued with. A line without one is issued as it is
  for (const [index, li] of Array.from(invoice.lineItems.entries())) {
    const problem = vatProblem(vatTreatment(li), li.taxRate?.rate ?? 0);
    if (problem) return { error: problem, line: index + 1, item: li.description };
  }

  const settings = await prismadb.invoice_Settings.findFirst();
  if (!settings) {
    throw new Error("Invoice settings not configured. Please configure in Admin > Invoices.");
  }

  const seriesId = invoice.seriesId ?? settings.defaultSeriesId;
  if (!seriesId) {
    throw new Error("No invoice series configured");
  }

  // Fetch FX rate outside the transaction (network call). Returned, not thrown:
  // Next.js hides the message of a thrown server action error in production.
  let fxRate: Decimal;
  try {
    fxRate = await fetchFxRate(invoice.currency, settings.baseCurrency);
  } catch (err) {
    console.error("[ISSUE_INVOICE] FX rate lookup failed:", err);
    return {
      error: "FX_RATE_UNAVAILABLE" as const,
      from: invoice.currency,
      to: settings.baseCurrency,
    };
  }

  const issueInTransaction = () => prismadb.$transaction(
    async (tx) => {
      // Calendar dates are kept as UTC midnight of the day; today is the day in the app's time zone, and it also
      // decides the number's year and month
      const today = new Date(`${formatInAppTimeZone(new Date(), "YYYY-MM-DD")}T00:00:00Z`);
      const { number } = await consumeNextNumber(tx, seriesId, today);

      // Snapshot account billing info (customer)
      const acct = invoice.account;
      const billingSnapshot = {
        name: acct.name,
        street: acct.billing_street ?? null,
        city: acct.billing_city ?? null,
        zip: acct.billing_postal_code ?? null,
        state: acct.billing_state ?? null,
        country: acct.billing_country ?? null,
        vat_id: acct.vat ?? null,
        registration_id: acct.company_id ?? null,
        pdf_language: invoicePdfLanguage(invoice),
      };

      // Snapshot per-line taxRateSnapshot and recompute totals
      const lineInputs = invoice.lineItems.map((li) => ({
        quantity: new Decimal(li.quantity.toString()),
        unitPrice: new Decimal(li.unitPrice.toString()),
        discountPercent: new Decimal(li.discountPercent.toString()),
        taxRate: li.taxRate ? new Decimal(li.taxRate.rate.toString()) : new Decimal(0),
      }));
      const totals = computeInvoiceTotals(lineInputs);

      // Update each line item with taxRateSnapshot, with its VAT category, and with its amounts at that rate: the rate
      // may have changed since the draft was saved, and the totals above already use the current one
      for (let i = 0; i < invoice.lineItems.length; i++) {
        const li = invoice.lineItems[i];
        const snapshotRate = li.taxRate ? li.taxRate.rate : null;
        const lt = computeLineTotal(lineInputs[i]);
        await tx.invoice_LineItems.update({
          where: { id: li.id },
          data: {
            taxRateSnapshot: snapshotRate,
            ...vatTreatment(li),
            lineSubtotal: lt.lineSubtotal.toString(),
            lineVat: lt.lineVat.toString(),
            lineTotal: lt.lineTotal.toString(),
          },
        });
      }

      const issueDate = input.issueDate ?? today;
      const taxableSupplyDate = input.taxableSupplyDate ?? issueDate;
      const defaultDueDate = new Date(issueDate);
      defaultDueDate.setUTCDate(defaultDueDate.getUTCDate() + settings.defaultDueDays);
      const dueDate = input.dueDate ?? invoice.dueDate ?? defaultDueDate;

      // Only if still the draft read above: someone may have issued or edited it since
      const updated = await tx.invoices.update({
        where: { id: invoice.id, status: "DRAFT", updatedAt: invoice.updatedAt },
        data: {
          status: "ISSUED",
          number,
          seriesId,
          issueDate,
          taxableSupplyDate,
          dueDate,
          billingSnapshot,
          baseCurrency: settings.baseCurrency,
          fxRateToBase: fxRate.toString(),
          subtotal: totals.subtotal.toString(),
          discountTotal: totals.discountTotal.toString(),
          vatTotal: totals.vatTotal.toString(),
          grandTotal: totals.grandTotal.toString(),
          balanceDue: totals.grandTotal.toString(),
          activity: {
            create: { actorId: user.id, action: "ISSUED" },
          },
        },
        include: {
          lineItems: { include: { taxRate: true }, orderBy: { position: "asc" } },
          account: true,
          originalInvoice: { select: { id: true, type: true, number: true } },
        },
      });

      const original = creditedInvoice(updated);
      if (original) await settleByCreditNote(tx, original.id, user.id);

      return updated;
    },
    { isolationLevel: "Serializable" }
  ).catch(async (err) => {
    // Rolled back, with the number. The other run may have won the invoice, or only the series.
    const { status, updatedAt } = await prismadb.invoices.findUniqueOrThrow({
      where: { id: invoice.id },
      select: { status: true, updatedAt: true },
    });
    // Still a draft, but edited since it was read: nothing was issued, and another try would fail the same way
    if (status === "DRAFT" && updatedAt.getTime() !== invoice.updatedAt.getTime()) return "CHANGED_MEANWHILE" as const;
    if (status === "DRAFT") throw err;
    return null;
  });

  // Two issues at the same moment can meet on the series or on the number lookup, and a credit note can meet a payment or
  // another credit note on its original invoice. Postgres then refuses one; it took no number and can run again.
  let result;
  for (let attempt = 1; ; attempt++) {
    try {
      result = await issueInTransaction();
      break;
    } catch (err) {
      if (attempt >= 10 || !isWriteConflict(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 50 * attempt));
    }
  }
  if (result === "CHANGED_MEANWHILE") return { error: "CHANGED_MEANWHILE" as const };
  if (!result) return { error: "NOT_DRAFT" as const };

  // After transaction: generate PDF (non-blocking for the legal issuance)
  try {
    const pdfData = buildInvoicePdfData(result, settings, invoicePdfLanguage(result));
    const pdfBuffer = await renderInvoicePdf({ ...pdfData, logo: await getInvoiceLogo(settings.logoKey) });
    const storageKey = await uploadInvoicePdf(result.id, pdfBuffer);

    // A regenerated PDF may be there already, and it is the newer one
    await prismadb.invoices.updateMany({
      where: { id: result.id, pdfStorageKey: null },
      data: { pdfStorageKey: storageKey, pdfGeneratedAt: new Date() },
    });
  } catch (err) {
    console.error("[ISSUE_INVOICE] PDF generation failed:", err);
    // Do NOT fail — invoice is legally issued
  }

  return serializeDecimals(result);
}
