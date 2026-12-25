import { prismadb } from "@/lib/prisma";
import { invoiceReadScopeWhere, type UserCtx } from "@/lib/invoices/permissions";
import { ISSUED_WHERE } from "@/lib/invoices/ubl";

/** The invoices a credit note for this customer can name: issued ones that the user may read. */
export const creditableWhere = (accountId: string, user: UserCtx) => ({
  AND: [{ type: "INVOICE" as const, accountId }, ISSUED_WHERE, invoiceReadScopeWhere(user)],
});

/** Can this document name this invoice as its original? */
export async function isCreditable(
  originalInvoiceId: string,
  { type, accountId }: { type: string; accountId: string },
  user: UserCtx,
): Promise<boolean> {
  return (
    type === "CREDIT_NOTE" &&
    (await prismadb.invoices.count({ where: { id: originalInvoiceId, ...creditableWhere(accountId, user) } })) > 0
  );
}
