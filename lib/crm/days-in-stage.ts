import { formatInAppTimeZone } from "@/i18n/time-zone";

type Deal = {
  status?: string | null;
  sales_stage?: string | null;
  stage_entered_at?: Date | string | null;
};

// The calendar day of a moment in the app's time zone, as a day number: no daylight saving, no time of day.
const dayNumber = (at: Date | string) => Date.parse(formatInAppTimeZone(at, "YYYY-MM-DD")) / 86_400_000;

/**
 * Calendar days since an open deal entered its current sales stage: 0 on the first day, 1 from the next midnight in the
 * app's time zone. "unknown" when that day was never recorded. Null when there is nothing to count: the deal is not
 * active, or it has no stage.
 */
export function daysInStage(deal: Deal, now: Date = new Date()): number | "unknown" | null {
  if (deal.status !== "ACTIVE" || !deal.sales_stage) return null;
  if (!deal.stage_entered_at) return "unknown";
  // `now` can be the clock of the browser, and that can be behind the server.
  return Math.max(0, dayNumber(now) - dayNumber(deal.stage_entered_at));
}
