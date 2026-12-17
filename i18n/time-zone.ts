/** The time zone the app shows dates in (next-intl) and counts report days and months in. */
export const APP_TIME_ZONE = "Europe/Prague";

/**
 * A date as moment's `format(pattern)` gives it (YYYY, YY, MM, DD, HH, mm), but in APP_TIME_ZONE: the server and the
 * browser render the same text. No date gives an empty text.
 */
export function formatInAppTimeZone(date: Date | string | null | undefined, pattern: string): string {
  if (date == null) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(date));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  const values: Record<string, string> = {
    YYYY: part("year"), YY: part("year").slice(-2), MM: part("month"), DD: part("day"), HH: part("hour"), mm: part("minute"),
  };
  return pattern.replace(/YYYY|YY|MM|DD|HH|mm/g, (token) => values[token]);
}
