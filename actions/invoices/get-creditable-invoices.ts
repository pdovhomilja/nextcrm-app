"use server";

import { prismadb } from "@/lib/prisma";
import { requireAuthenticated } from "@/lib/authz";
import { creditableWhere } from "@/lib/invoices/credit-note";

/** What the form of a credit note offers as the original invoice, the newest first. */
export async function getCreditableInvoices(accountId: string) {
  const user = await requireAuthenticated();
  const invoices = await prismadb.invoices.findMany({
    where: creditableWhere(accountId, user),
    orderBy: [{ issueDate: "desc" }, { number: "desc" }],
    select: { id: true, number: true, issueDate: true },
  });
  return invoices.map(({ id, number, issueDate }) => ({ id, number: number!, issueDate: issueDate!.toISOString().slice(0, 10) }));
}
