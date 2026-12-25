/**
 * The invoice a credit note names. Older versions stored the source of every duplicate in the same column, so it
 * counts only from a credit note to an issued invoice.
 */
export function creditedInvoice<T extends { type: string; number: string | null }>(invoice: {
  type: string;
  originalInvoice: T | null;
}): T | null {
  const original = invoice.type === "CREDIT_NOTE" ? invoice.originalInvoice : null;
  return original?.type === "INVOICE" && original.number ? original : null;
}
