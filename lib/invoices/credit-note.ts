import { prismadb } from "@/lib/prisma";
import { invoiceReadScopeWhere, type UserCtx } from "@/lib/invoices/permissions";
import { ISSUED_WHERE } from "@/lib/invoices/ubl";

/** The invoices a credit note for this customer can name: issued ones that the user may read. */
export const creditableWhere = (accountId: string, user: UserCtx) => ({
  AND: [{ type: "INVOICE" as const, accountId }, ISSUED_WHERE, invoiceReadScopeWhere(user)],
});

export async function assertCreditable(
  originalInvoiceId: string,
  { type, accountId }: { type: string; accountId: string },
  user: UserCtx,
): Promise<void> {
  const found =
    type === "CREDIT_NOTE" &&
    (await prismadb.invoices.count({ where: { id: originalInvoiceId, ...creditableWhere(accountId, user) } })) > 0;
  if (!found) throw new Error("This document cannot name this invoice as its original");
}

/**
 * The invoice a credit note names. Older versions stored the source of every duplicate in the same column, so it
 * counts only from a credit note to an issued invoice, as in the UBL file.
 */
export function creditedInvoice<T extends { type: string; number: string | null }>(invoice: {
  type: string;
  originalInvoice: T | null;
}): T | null {
  const original = invoice.type === "CREDIT_NOTE" ? invoice.originalInvoice : null;
  return original?.type === "INVOICE" && original.number ? original : null;
}
