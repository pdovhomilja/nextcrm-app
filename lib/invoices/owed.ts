import { Decimal } from "decimal.js";
import type { Prisma } from "@prisma/client";

export const OWED = {
  type: true,
  balanceDue: true,
  currency: true,
  creditNotes: {
    where: { type: "CREDIT_NOTE", status: { notIn: ["DRAFT", "CANCELLED"] } },
    orderBy: { number: "asc" },
    select: { number: true, currency: true, grandTotal: true },
  },
} satisfies Prisma.InvoicesSelect;

/** A Prisma Decimal, or the string it turns into on its way to the browser. */
type Amount = { toString(): string };

export interface OwedInvoice {
  type: string;
  balanceDue: Amount;
  currency: string;
  creditNotes: { currency: string; grandTotal: Amount }[];
}

/**
 * What the credit notes come to. Null: not known, because one is in another currency. Only invoices are credited: older
 * versions also tied a copy of a credit note to its source.
 */
export function credited(invoice: Omit<OwedInvoice, "balanceDue">): Decimal | null {
  if (invoice.type !== "INVOICE") return new Decimal(0);
  if (invoice.creditNotes.some((note) => note.currency !== invoice.currency)) return null;
  return invoice.creditNotes.reduce((sum, note) => sum.plus(note.grandTotal.toString()), new Decimal(0));
}

/**
 * What the customer owes: the balance does not include credit notes, so their totals come off. The total and not the
 * balance of a credit note, which is also zero when it was set off. Null: nothing to ask for, or not known, because a
 * credit note is in another currency.
 */
export function amountOwed(invoice: OwedInvoice): Decimal | null {
  const credit = credited(invoice);
  const owed = credit && new Decimal(invoice.balanceDue.toString()).minus(credit);
  return owed?.gt(0) ? owed : null;
}

/**
 * Whether the payments and the credit notes cover the total: such an invoice is PAID. With a credit note in another
 * currency only the payments count.
 */
export function isCovered(invoice: OwedInvoice): boolean {
  return new Decimal(invoice.balanceDue.toString()).lte(credited(invoice) ?? 0);
}

/** By how much the payments and the credit notes are more than the total. Null: not known, as above. */
export function amountOverpaid(
  invoice: Omit<OwedInvoice, "balanceDue"> & { grandTotal: Amount; paidTotal: Amount },
): Decimal | null {
  const credit = credited(invoice);
  return credit && Decimal.max(credit.plus(invoice.paidTotal.toString()).minus(invoice.grandTotal.toString()), 0);
}
