import type { Prisma } from "@prisma/client";
import { APP_TIME_ZONE } from "@/i18n/time-zone";

export type { ReportScope } from "@/lib/authz/scopes/report-scope";

export type ReportCategory = "sales" | "leads" | "accounts" | "activity" | "campaigns" | "users";

export const REPORT_CATEGORIES: ReportCategory[] = ["sales", "leads", "accounts", "activity", "campaigns", "users"];

export type ReportFilters = {
  dateFrom: Date;
  dateTo: Date;
  assigneeId?: string;
  accountId?: string;
  salesStage?: string;
  campaignId?: string;
  industryType?: string;
  userRole?: string;
};

export type ChartDataPoint = { name: string; Number: number };

export type KPIData = {
  label: string;
  /** null: nothing to work the figure out from. */
  value: number | null;
  previousValue: number;
  changePercent: number;
  sparkline: number[];
  href: string;
};

export const EXPORT_FORMATS = ["csv", "pdf", "both"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type ScheduleFrequency = "daily" | "weekly" | "monthly" | "custom";

export type DatePreset = {
  key: string;
  labelKey: string;
  getRange: () => { from: Date; to: Date };
};

export const DATE_PRESETS: DatePreset[] = [
  { key: "7d", labelKey: "last7Days", getRange: () => { const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 7); return { from, to }; } },
  { key: "30d", labelKey: "last30Days", getRange: () => { const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 30); return { from, to }; } },
  { key: "90d", labelKey: "last90Days", getRange: () => { const to = new Date(); const from = new Date(); from.setDate(from.getDate() - 90); return { from, to }; } },
  { key: "ytd", labelKey: "yearToDate", getRange: () => { const to = new Date(); const from = new Date(to.getFullYear(), 0, 1); return { from, to }; } },
  { key: "all", labelKey: "allTime", getRange: () => { const to = new Date(); const from = new Date(2020, 0, 1); return { from, to }; } },
];

// The parts of `instant` as a wall clock in the app's time zone, read back as if they were UTC.
function wallClock(instant: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: APP_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(instant).map((x) => [x.type, x.value])
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

/** The instant a calendar day (YYYY-MM-DD) plus `days` starts in the app's time zone (summer time included). */
function dayStart(day: string, days = 0): Date {
  const [y, m, d] = day.split("-").map(Number);
  const midnight = Date.UTC(y, m - 1, d + days);
  const guess = midnight - (wallClock(midnight) - midnight);
  return new Date(midnight - (wallClock(guess) - guess));
}

/** The month (YYYY-MM) of a date in the app's time zone: the key report charts group by. */
export function reportMonth(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit" }).format(date);
}

export function parseSearchParamsToFilters(params: URLSearchParams): ReportFilters {
  const fromStr = params.get("from");
  const toStr = params.get("to");
  const now = new Date();
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  return {
    // `from` and `to` are calendar days (YYYY-MM-DD) in the app's time zone; `to` includes its whole day.
    dateFrom: fromStr ? dayStart(fromStr) : thirtyDaysAgo,
    dateTo: toStr ? new Date(dayStart(toStr, 1).getTime() - 1) : now,
    assigneeId: params.get("assigneeId") ?? undefined,
    accountId: params.get("accountId") ?? undefined,
    salesStage: params.get("salesStage") ?? undefined,
    campaignId: params.get("campaignId") ?? undefined,
    industryType: params.get("industryType") ?? undefined,
    userRole: params.get("userRole") ?? undefined,
  };
}

/** Convert a Record<string, number> to ChartDataPoint[], optionally sorted by key */
export function groupedToChartData(
  grouped: Record<string, number>,
  sort = false
): ChartDataPoint[] {
  const keys = sort ? Object.keys(grouped).sort() : Object.keys(grouped);
  return keys.map((name) => ({ name, Number: grouped[name] }));
}

export function filtersToSearchParams(filters: ReportFilters): string {
  const params = new URLSearchParams();
  params.set("from", new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(filters.dateFrom));
  params.set("to", new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(filters.dateTo));
  if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
  if (filters.accountId) params.set("accountId", filters.accountId);
  if (filters.salesStage) params.set("salesStage", filters.salesStage);
  if (filters.campaignId) params.set("campaignId", filters.campaignId);
  if (filters.industryType) params.set("industryType", filters.industryType);
  if (filters.userRole) params.set("userRole", filters.userRole);
  return params.toString();
}

export { CAMPAIGN_NOT_DELETED } from "@/lib/authz/scopes/campaign-not-deleted";

// Tasks on a soft-deleted board drop out of reports (they stay in the DB);
// tasks without a section still count. Use inside AND, like CAMPAIGN_NOT_DELETED.
export const TASK_NOT_ON_DELETED_BOARD: Prisma.TasksWhereInput = {
  OR: [{ section: null }, { assigned_section: { board_relation: { deletedAt: null } } }],
};
