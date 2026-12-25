"use server";

import JSZip from "jszip";
import { requireAuthenticated } from "@/lib/authz";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { buildInvoiceUbl, ISSUED_WHERE, ublFileName, UBL_INCLUDE, type UblProblem } from "@/lib/invoices/ubl";
import { prismadb } from "@/lib/prisma";
import { exportInvoicesUblSchema } from "@/types/invoice";

/** The UBL files of the invoices issued from one day to another, both included, as a ZIP in base64. */
export async function exportInvoicesUbl(raw: unknown) {
  const user = await requireAuthenticated();
  const { from, to } = exportInvoicesUblSchema.parse(raw);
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
  const leftOut: { id: string; number: string; problems: UblProblem[] }[] = [];
  for (const invoice of invoices) {
    const number = invoice.number!;
    const result = buildInvoiceUbl(invoice, settings);
    if ("problems" in result) {
      leftOut.push({ id: invoice.id, number, problems: result.problems });
      continue;
    }
    // A number is unique only in its series
    let name = ublFileName(number);
    for (let i = 2; zip.file(name); i++) name = ublFileName(`${number}-${i}`);
    zip.file(name, result.xml);
    exported++;
  }

  return {
    zip: exported > 0 ? await zip.generateAsync({ type: "base64", compression: "DEFLATE" }) : null,
    exported,
    leftOut,
  };
}
