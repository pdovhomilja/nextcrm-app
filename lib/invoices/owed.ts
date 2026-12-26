import { Prisma } from "@prisma/client";

export const OWED = {
  balanceDue: true,
  currency: true,
  creditNotes: {
    where: { type: "CREDIT_NOTE", status: { notIn: ["DRAFT", "CANCELLED"] } },
    orderBy: { number: "asc" },
    select: { number: true, currency: true, grandTotal: true },
  },
} satisfies Prisma.InvoicesSelect;

export type OwedInvoice = Prisma.InvoicesGetPayload<{ select: typeof OWED }>;

/** What the credit notes come to. Null: not known, because one is in another currency. */
function credited(invoice: Omit<OwedInvoice, "balanceDue">): Prisma.Decimal | null {
  if (invoice.creditNotes.some((note) => note.currency !== invoice.currency)) return null;
  return invoice.creditNotes.reduce((sum, note) => sum.plus(note.grandTotal), new Prisma.Decimal(0));
}

/**
 * What the customer owes: the balance does not include credit notes, so their totals come off. The total and not the
 * balance of a credit note, which is also zero when it was set off. Null: nothing to ask for, or not known, because a
 * credit note is in another currency.
 */
export function amountOwed(invoice: OwedInvoice): Prisma.Decimal | null {
  const credit = credited(invoice);
  const owed = credit && invoice.balanceDue.minus(credit);
  return owed?.gt(0) ? owed : null;
}

/** By how much the payments and the credit notes are more than the total. Null: not known, as above. */
export function amountOverpaid(
  invoice: Omit<OwedInvoice, "balanceDue"> & { grandTotal: Prisma.Decimal; paidTotal: Prisma.Decimal },
): Prisma.Decimal | null {
  const credit = credited(invoice);
  return credit && Prisma.Decimal.max(invoice.paidTotal.plus(credit).minus(invoice.grandTotal), 0);
}
