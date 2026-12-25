import { NextRequest, NextResponse } from "next/server";
import {
  requireAuthenticated,
  unauthorizedResponse,
  notFoundOrForbiddenResponse,
  AuthenticationError,
} from "@/lib/authz";
import { prismadb } from "@/lib/prisma";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { buildInvoiceUbl, ISSUED_WHERE, ublFileName, UBL_INCLUDE } from "@/lib/invoices/ubl";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ invoiceId: string }> }
) {
  const { invoiceId } = await params;
  let user;
  try {
    user = await requireAuthenticated({ partner: true });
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

  const result = buildInvoiceUbl(invoice, await prismadb.invoice_Settings.findFirst());
  if ("problems" in result) return NextResponse.json(result, { status: 422 });

  return new NextResponse(result.xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(ublFileName(invoice.number!))}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
