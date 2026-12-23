import { prismadb } from "@/lib/prisma";
import type { ReportFilters, ChartDataPoint } from "./types";
import { groupedToChartData, reportMonth } from "./types";
import { getExchangeRates, convertAmount } from "@/lib/currency";
import { Decimal } from "@prisma/client/runtime/client";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import { getReportScope } from "@/lib/authz/scopes/report-scope";

const DEFAULT_SCOPE: ReportScope = getReportScope({ id: "", role: "manager" });

function dateRangeWhere(filters: ReportFilters) {
  return {
    created_on: { gte: filters.dateFrom, lte: filters.dateTo },
    deletedAt: null,
  };
}

export async function getRevenue(
  filters: ReportFilters,
  displayCurrency: string,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<number> {
  const opps = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), status: "CLOSED", ...scope.opportunity },
    select: { budget: true, currency: true },
  });
  const rates = await getExchangeRates();
  let total = new Decimal(0);
  for (const opp of opps) {
    const budget = new Decimal(opp.budget?.toString() ?? "0");
    const from = opp.currency || displayCurrency;
    const converted = convertAmount(budget, from, displayCurrency, rates);
    total = total.add(converted ?? budget);
  }
  return total.toNumber();
}

export async function getPipelineValue(
  filters: ReportFilters,
  displayCurrency: string,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<number> {
  const opps = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), status: "ACTIVE", ...scope.opportunity },
    select: { budget: true, currency: true },
  });
  const rates = await getExchangeRates();
  let total = new Decimal(0);
  for (const opp of opps) {
    const budget = new Decimal(opp.budget?.toString() ?? "0");
    const from = opp.currency || displayCurrency;
    const converted = convertAmount(budget, from, displayCurrency, rates);
    total = total.add(converted ?? budget);
  }
  return total.toNumber();
}

export async function getOppsByStage(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const opps = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), ...scope.opportunity },
    select: { assigned_sales_stage: { select: { name: true } } },
  });
  const grouped: Record<string, number> = {};
  for (const opp of opps) {
    const stage = opp.assigned_sales_stage?.name ?? "Unassigned";
    grouped[stage] = (grouped[stage] || 0) + 1;
  }
  return groupedToChartData(grouped);
}

export async function getOppsByMonth(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const opps = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), ...scope.opportunity },
    select: { created_on: true },
  });
  const grouped: Record<string, number> = {};
  for (const opp of opps) {
    if (!opp.created_on) continue;
    const d = new Date(opp.created_on);
    const key = reportMonth(d);
    grouped[key] = (grouped[key] || 0) + 1;
  }
  return groupedToChartData(grouped, true);
}

export async function getWinLossRate(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<{ won: number; total: number; rate: number }> {
  const won = await prismadb.crm_Opportunities.count({
    where: { ...dateRangeWhere(filters), status: "CLOSED", ...scope.opportunity },
  });
  const total = await prismadb.crm_Opportunities.count({
    where: { ...dateRangeWhere(filters), status: { in: ["CLOSED", "INACTIVE"] }, ...scope.opportunity },
  });
  return { won, total, rate: total > 0 ? Math.round((won / total) * 100) : 0 };
}

export async function getAvgDealSize(
  filters: ReportFilters,
  displayCurrency: string,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<number> {
  const won = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), status: "CLOSED", ...scope.opportunity },
    select: { budget: true, currency: true },
  });
  // The budget column is never null: 0 is a deal without an amount, which has no size to average.
  const opps = won.filter((opp) => Number(opp.budget) !== 0);
  if (opps.length === 0) return 0;
  const rates = await getExchangeRates();
  let total = new Decimal(0);
  for (const opp of opps) {
    const budget = new Decimal(opp.budget?.toString() ?? "0");
    const from = opp.currency || displayCurrency;
    const converted = convertAmount(budget, from, displayCurrency, rates);
    total = total.add(converted ?? budget);
  }
  return total.div(opps.length).toDecimalPlaces(2).toNumber();
}

export async function getSalesCycleLength(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<number> {
  const opps = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), status: "CLOSED", close_date: { not: null }, ...scope.opportunity },
    select: { created_on: true, close_date: true },
  });
  if (opps.length === 0) return 0;
  let totalDays = 0;
  for (const opp of opps) {
    if (!opp.created_on || !opp.close_date) continue;
    const diff = opp.close_date.getTime() - opp.created_on.getTime();
    totalDays += diff / (1000 * 60 * 60 * 24);
  }
  return Math.round(totalDays / opps.length);
}

export type ForecastRow = {
  /** "overdue", a month ("2026-12"), "noCloseDate" or "total". */
  name: string;
  deals: number;
  budget: number;
  /** Budget times the probability of the sales stage. Null when no deal of the row has a stage with a probability. */
  weighted: number | null;
  /** Budget of the deals without a stage, or in a stage without a probability: unknown, so not in `weighted`. */
  notWeighted: number;
};

/**
 * The deals of getPipelineValue by the month they are expected to close in, plus one row for those past their expected
 * close date and one for those without a date. The total row is the pipeline value. Months without deals have no row.
 */
export async function getForecastByMonth(
  filters: ReportFilters,
  displayCurrency: string,
  scope: ReportScope = DEFAULT_SCOPE,
  now: Date = new Date(),
): Promise<ForecastRow[]> {
  const opps = await prismadb.crm_Opportunities.findMany({
    where: { ...dateRangeWhere(filters), status: "ACTIVE", ...scope.opportunity },
    select: { budget: true, currency: true, close_date: true, assigned_sales_stage: { select: { probability: true } } },
  });
  if (opps.length === 0) return [];
  const rates = await getExchangeRates();
  const today = formatInAppTimeZone(now, "YYYY-MM-DD");
  // The close date is a day: a deal expected to close today is not overdue yet.
  const rowOf = (closeDate: Date | null) => {
    if (!closeDate) return "noCloseDate";
    return formatInAppTimeZone(closeDate, "YYYY-MM-DD") < today ? "overdue" : reportMonth(closeDate);
  };

  const zero = new Decimal(0);
  const sums = new Map<string, { deals: number; budget: Decimal; weighted: Decimal | null; notWeighted: Decimal }>();
  for (const opp of opps) {
    const amount = new Decimal(opp.budget?.toString() ?? "0");
    // Without a rate the amount counts as it is, as in the pipeline value.
    const budget = convertAmount(amount, opp.currency || displayCurrency, displayCurrency, rates) ?? amount;
    const probability = opp.assigned_sales_stage?.probability ?? null;
    for (const name of [rowOf(opp.close_date), "total"]) {
      const sum = sums.get(name) ?? { deals: 0, budget: zero, weighted: null, notWeighted: zero };
      sum.deals += 1;
      sum.budget = sum.budget.add(budget);
      if (probability === null) sum.notWeighted = sum.notWeighted.add(budget);
      else sum.weighted = (sum.weighted ?? zero).add(budget.mul(probability).div(100));
      sums.set(name, sum);
    }
  }

  const months = Array.from(sums.keys()).filter((name) => /^\d/.test(name)).sort();
  return ["overdue", ...months, "noCloseDate", "total"].flatMap((name) => {
    const sum = sums.get(name);
    if (!sum) return [];
    return [{
      name,
      deals: sum.deals,
      budget: sum.budget.toNumber(),
      weighted: sum.weighted && sum.weighted.toDecimalPlaces(2).toNumber(),
      notWeighted: sum.notWeighted.toNumber(),
    }];
  });
}
