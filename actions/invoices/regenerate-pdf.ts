"use server";

import { revalidatePath } from "next/cache";
import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { mapLegacyRole } from "@/lib/authz";
import { canReadInvoice, type InvoiceStatus } from "@/lib/invoices/permissions";
import { invoicePdfLanguage } from "@/lib/invoices/pdf/i18n";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { getInvoiceLogo, uploadInvoicePdf } from "@/lib/invoices/storage";
import { buildInvoicePdfData } from "@/lib/invoices/pdf/build-pdf-data";

export type RegenerateResult =
  | { ok: true; pdfGeneratedAt: string }
  | { ok: false; error: string };

export async function regenerateInvoicePdf(
  invoiceId: string
): Promise<RegenerateResult> {
  let user;
  try {
    user = await getUser();
  } catch {
    return { ok: false, error: "Unauthorized" };
  }

  try {
    const invoice = await prismadb.invoices.findUniqueOrThrow({
      where: { id: invoiceId },
      include: {
        lineItems: {
          include: { taxRate: true },
          orderBy: { position: "asc" },
        },
        account: true,
        originalInvoice: { select: { type: true, number: true } },
      },
    });

    // Permission: manager/admin OR the creator of the invoice
    if (
      !canReadInvoice(
        { status: invoice.status as InvoiceStatus, createdBy: invoice.createdBy },
        { id: user.id, role: mapLegacyRole(user.role) },
      )
    ) {
      return { ok: false, error: "Forbidden" };
    }

    if (invoice.status === "DRAFT") {
      return {
        ok: false,
        error: "Draft invoices don't have PDFs — issue the invoice first",
      };
    }

    if (!invoice.number || !invoice.issueDate) {
      return {
        ok: false,
        error: "Invoice is missing number or issue date",
      };
    }

    const settings = await prismadb.invoice_Settings.findFirst();

    const pdfData = buildInvoicePdfData(
      invoice,
      settings,
      invoicePdfLanguage(invoice)
    );

    const pdfBuffer = await renderInvoicePdf({ ...pdfData, logo: await getInvoiceLogo(settings?.logoKey) });
    const storageKey = await uploadInvoicePdf(invoice.id, pdfBuffer);

    const pdfGeneratedAt = new Date();
    await prismadb.$transaction(async (tx) => {
      // The first update locks the row, so two runs at once record the keys in order
      const { pdfStorageKey: previousKey } = await tx.invoices.update({
        where: { id: invoice.id },
        data: { pdfGeneratedAt },
        select: { pdfStorageKey: true },
      });
      await tx.invoices.update({
        where: { id: invoice.id },
        data: {
          pdfStorageKey: storageKey,
          activity: {
            create: {
              actorId: user.id,
              action: "PDF_REGENERATED",
              meta: { previousKey, key: storageKey },
            },
          },
        },
      });
    });

    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, pdfGeneratedAt: pdfGeneratedAt.toISOString() };
  } catch (err) {
    console.error("[regenerateInvoicePdf] failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return { ok: false, error: message };
  }
}
