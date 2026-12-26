"use server";

import JSZip from "jszip";
import { requireAuthenticated } from "@/lib/authz";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { E_INVOICE_FORMATS, eInvoiceFileName } from "@/lib/invoices/einvoice-files";
import { ISSUED_WHERE, UBL_INCLUDE, type EInvoiceProblem } from "@/lib/invoices/ubl";
import { prismadb } from "@/lib/prisma";
import { exportEInvoicesSchema } from "@/types/invoice";

/** The UBL or ISDOC files of the invoices issued from one day to another, both included, as a ZIP in base64. */
export async function exportEInvoices(raw: unknown) {
  const user = await requireAuthenticated();
  const { from, to, format } = exportEInvoicesSchema.parse(raw);
  const afterLastDay = new Date(to);
  afterLastDay.setUTCDate(afterLastDay.getUTCDate() + 1);

  const [invoices, settings] = await Promise.all([
    prismadb.invoices.findMany({
      where: { AND: [invoiceReadScopeWhere(user), ISSUED_WHERE, { issueDate: { gte: from, lt: afterLastDay } }] },
      include: UBL_INCLUDE,
      orderBy: [{ issueDate: "asc" }, { number: "asc" }],
    }),
    prismadb.invoice_Settings.findFirst(),
  ]);

  const zip = new JSZip();
  let exported = 0;
  const leftOut: { id: string; number: string; problems: EInvoiceProblem[] }[] = [];
  for (const invoice of invoices) {
    const number = invoice.number!;
    const result = E_INVOICE_FORMATS[format].build(invoice, settings);
    if ("problems" in result) {
      leftOut.push({ id: invoice.id, number, problems: result.problems });
      continue;
    }
    // A number is unique only in its series
    let name = eInvoiceFileName(number, format);
    for (let i = 2; zip.file(name); i++) name = eInvoiceFileName(`${number}-${i}`, format);
    zip.file(name, result.xml);
    exported++;
  }

  return {
    zip: exported > 0 ? await zip.generateAsync({ type: "base64", compression: "DEFLATE" }) : null,
    exported,
    leftOut,
  };
}
