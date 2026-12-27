import { isCovered, type OwedInvoice } from "./owed";

/** The statuses an unpaid invoice leaves when it becomes OVERDUE. */
export const OPEN_STATUSES = ["ISSUED", "SENT", "PARTIALLY_PAID"] as const;

/** Midnight UTC of the day `now` is in. */
export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Due dates are calendar days kept as UTC midnight of the day (invoices issued before Dec 2026 may carry another
 * hour: issuing then added the default due days to the current time). So compare days: an invoice due today is not
 * late yet.
 */
export function isPastDue(dueDate: Date | string, now: Date): boolean {
  return new Date(dueDate) < startOfUtcDay(now);
}

/** Only invoices are a debt of the customer: credit notes and proformas are never overdue. */
export const OVERDUE_TYPE = "INVOICE";

/**
 * The invoices the daily job marks OVERDUE, as a Prisma filter for one of the open statuses: an invoice with money
 * still owed, due before today. The filter cannot count credit notes: the job leaves out `coveredInvoices` as well.
 * `isOverdue` below is the same rule for one row; a test runs both on the same rows.
 */
export function overdueWhere(status: (typeof OPEN_STATUSES)[number], now: Date) {
  return { type: OVERDUE_TYPE, status, dueDate: { lt: startOfUtcDay(now) }, balanceDue: { gt: 0 } } as const;
}

export interface OverdueRow extends OwedInvoice {
  status: string;
  dueDate: Date | string | null;
}

export const UNPAID_STATUSES: readonly string[] = [...OPEN_STATUSES, "OVERDUE"];

/** Whether an invoice is overdue, or will be at the job's next run: what the invoice list shows in red. */
export function isOverdue(row: OverdueRow, now: Date): boolean {
  return (
    row.type === OVERDUE_TYPE &&
    UNPAID_STATUSES.includes(row.status) &&
    row.dueDate != null &&
    isPastDue(row.dueDate, now) &&
    !isCovered(row)
  );
}
