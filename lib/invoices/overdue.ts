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
