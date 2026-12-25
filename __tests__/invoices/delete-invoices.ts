import type { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";

/** Test cleanup: the database refuses to delete an invoice that still has payments or activity. */
export async function deleteInvoices(where: Prisma.InvoicesWhereInput) {
  await prismadb.invoice_Payments.deleteMany({ where: { invoice: where } });
  await prismadb.invoice_Activity.deleteMany({ where: { invoice: where } });
  await prismadb.invoices.deleteMany({ where });
}
