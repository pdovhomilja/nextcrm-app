import { normalizeAmount } from "@/lib/amount";
import { prismadb } from "@/lib/prisma";
import type { ReportFilters, ChartDataPoint } from "./types";
import { groupedToChartData, reportMonth } from "./types";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import { getReportScope } from "@/lib/authz/scopes/report-scope";

const DEFAULT_SCOPE: ReportScope = getReportScope({ id: "", role: "manager" });

export async function getNewAccounts(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const accounts = await prismadb.crm_Accounts.findMany({
    where: { createdAt: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.account },
    select: { createdAt: true },
  });
  const grouped: Record<string, number> = {};
  for (const a of accounts) {
    const d = new Date(a.createdAt);
    const key = reportMonth(d);
    grouped[key] = (grouped[key] || 0) + 1;
  }
  return groupedToChartData(grouped, true);
}

export async function getAccountsByIndustry(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const accounts = await prismadb.crm_Accounts.findMany({
    where: { createdAt: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.account },
    select: { industry_type: { select: { name: true } } },
  });
  const grouped: Record<string, number> = {};
  for (const a of accounts) {
    const name = a.industry_type?.name ?? "Unknown";
    grouped[name] = (grouped[name] || 0) + 1;
  }
  return groupedToChartData(grouped);
}

/**
 * The ten accounts with the highest annual revenue. The field is free text ("1.200.000", "900,000", "$2M"), so the
 * database cannot sort it: every value is read first. `unclear` counts the accounts left out because their text is
 * not a number or can be read two ways.
 */
export async function getTopAccountsByRevenue(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<{ rows: ChartDataPoint[]; unclear: number }> {
  const accounts = await prismadb.crm_Accounts.findMany({
    where: { createdAt: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, annual_revenue: { not: null }, ...scope.account },
    select: { name: true, annual_revenue: true },
  });
  const read: ChartDataPoint[] = [];
  let unclear = 0;
  for (const a of accounts) {
    const amount = normalizeAmount(a.annual_revenue ?? "");
    if (amount === "") continue; // the form saves an emptied field as ""
    const value = amount === null ? NaN : Number(amount);
    if (Number.isFinite(value)) read.push({ name: a.name, Number: value });
    else unclear++;
  }
  const rows = read.sort((a, b) => b.Number - a.Number || a.name.localeCompare(b.name)).slice(0, 10);
  return { rows, unclear };
}

export async function getAccountsBySize(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const accounts = await prismadb.crm_Accounts.findMany({
    where: { createdAt: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.account },
    select: { employees: true },
  });
  const ranges = [
    { label: "1-10", min: 1, max: 10 },
    { label: "11-50", min: 11, max: 50 },
    { label: "51-200", min: 51, max: 200 },
    { label: "201-500", min: 201, max: 500 },
    { label: "500+", min: 501, max: Infinity },
    { label: "Unknown", min: -1, max: -1 },
  ];
  const counts: Record<string, number> = {};
  for (const r of ranges) counts[r.label] = 0;
  for (const a of accounts) {
    const emp = parseInt(a.employees ?? "", 10);
    if (isNaN(emp)) { counts["Unknown"]++; continue; }
    const range = ranges.find((r) => emp >= r.min && emp <= r.max);
    if (range) counts[range.label]++;
  }
  const result: ChartDataPoint[] = [];
  for (const key of Object.keys(counts)) {
    if (counts[key] > 0) result.push({ name: key, Number: counts[key] });
  }
  return result;
}
