import { formatInAppTimeZone } from "@/i18n/time-zone";

export const SCHEDULE_FREQUENCIES = ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

/** All dates here are calendar days kept as UTC midnight, like the other invoice dates. */
export interface ScheduleRule {
  frequency: ScheduleFrequency;
  startDate: Date;
  endDate: Date | null;
}

const MONTHS = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 } as const;

/** The calendar day it is at `now` in the app's time zone. */
export function appToday(now: Date): Date {
  return new Date(`${formatInAppTimeZone(now, "YYYY-MM-DD")}T00:00:00Z`);
}

export function addDays(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
}

/**
 * Date number `n` of the schedule, the start date being number 0. Always counted from the start date: a month
 * without its day gives the last day of that month, and the next month has the day again (31 Jan, 28 Feb, 31 Mar).
 */
function nthDate({ frequency, startDate }: ScheduleRule, n: number): Date {
  if (frequency === "WEEKLY") return addDays(startDate, 7 * n);
  const year = startDate.getUTCFullYear();
  const month = startDate.getUTCMonth() + n * MONTHS[frequency];
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(startDate.getUTCDate(), daysInMonth)));
}

/** The first date of the schedule that is not before `from`, or null if it ends before. */
export function nextScheduleDate(rule: ScheduleRule, from: Date): Date | null {
  let n = 0;
  while (nthDate(rule, n) < from) n++;
  const date = nthDate(rule, n);
  return rule.endDate && date > rule.endDate ? null : date;
}

/** The dates before `today` that still have no invoice, `next` being the date the schedule waits at. */
export function missedDates(rule: ScheduleRule, next: Date, today: Date): Date[] {
  const dates: Date[] = [];
  let date = nextScheduleDate(rule, next);
  while (date && date < today) {
    dates.push(date);
    date = nextScheduleDate(rule, addDays(date, 1));
  }
  return dates;
}

/** The day to look for the next date from, so that missed dates get no invoice. A date that is today is not missed. */
export function afterMissedDates(next: Date, today: Date): Date {
  return next > today ? next : today;
}
