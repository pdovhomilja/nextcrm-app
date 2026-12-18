import { startOfUtcDay } from "@/lib/invoices/overdue";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A reminder goes out on its day or, if the job was down or the send failed, up to six days later. An older one
 * lapses, so switching reminders on does not mail every customer with an old debt.
 */
export const REMINDER_GRACE_DAYS = 7;

/** Calendar days since the due date, in UTC like the due date itself: 1 on the day after it. */
export function daysPastDue(dueDate: Date, now: Date): number {
  return (startOfUtcDay(now).getTime() - startOfUtcDay(dueDate).getTime()) / DAY_MS;
}

/**
 * Which reminder of the schedule is due, as its day, or null. Only the latest day reached counts: after a missed
 * one the customer gets one reminder, not all of them. `lastDay` is the day of the reminder sent last.
 */
export function reminderDayDue(schedule: number[], daysLate: number, lastDay: number | null): number | null {
  const reached = Math.max(0, ...schedule.filter((day) => day <= daysLate));
  return reached > (lastDay ?? 0) && daysLate - reached < REMINDER_GRACE_DAYS ? reached : null;
}
