import { NextResponse } from "next/server";
import {
  requireAuthenticated,
  unauthorizedResponse,
  notFoundOrForbiddenResponse,
  AuthenticationError,
} from "@/lib/authz";
import { prismadb } from "@/lib/prisma";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { E_INVOICE_FORMATS, eInvoiceFileName, type EInvoiceFormat } from "@/lib/invoices/einvoice-files";
import { ISSUED_WHERE, UBL_INCLUDE } from "@/lib/invoices/ubl";

/** The download of one issued invoice as an electronic invoice, or 422 with what is missing. */
export async function eInvoiceResponse(invoiceId: string, format: EInvoiceFormat, auth: { partner?: boolean }) {
  let user;
  try {
    user = await requireAuthenticated(auth);
  } catch (e) {
    if (e instanceof AuthenticationError) return unauthorizedResponse();
    throw e;
  }

  // Same read scope as the PDF of the invoice
  const invoice = await prismadb.invoices.findFirst({
    where: { AND: [{ id: invoiceId }, ISSUED_WHERE, invoiceReadScopeWhere(user)] },
    include: UBL_INCLUDE,
  });
  if (!invoice) return notFoundOrForbiddenResponse();

  const result = E_INVOICE_FORMATS[format].build(invoice, await prismadb.invoice_Settings.findFirst());
  if ("problems" in result) return NextResponse.json(result, { status: 422 });

  return new NextResponse(result.xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(eInvoiceFileName(invoice.number!, format))}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
