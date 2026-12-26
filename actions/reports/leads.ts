import { prismadb } from "@/lib/prisma";
import type { ReportFilters, ChartDataPoint } from "./types";
import { groupedToChartData, reportMonth } from "./types";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import { getReportScope } from "@/lib/authz/scopes/report-scope";

const DEFAULT_SCOPE: ReportScope = getReportScope({ id: "", role: "manager" });

function groupByMonth(items: { createdAt?: Date | null }[]): ChartDataPoint[] {
  const grouped: Record<string, number> = {};
  for (const item of items) {
    if (!item.createdAt) continue;
    const d = new Date(item.createdAt);
    const key = reportMonth(d);
    grouped[key] = (grouped[key] || 0) + 1;
  }
  return groupedToChartData(grouped, true);
}

export async function getNewLeads(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const leads = await prismadb.crm_Leads.findMany({
    where: { createdAt: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.lead },
    select: { createdAt: true },
  });
  return groupByMonth(leads);
}

export async function getLeadSources(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const leads = await prismadb.crm_Leads.findMany({
    where: { createdAt: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.lead },
    select: { lead_source: { select: { name: true } } },
  });
  const grouped: Record<string, number> = {};
  for (const lead of leads) {
    const source = lead.lead_source?.name ?? "Unknown";
    grouped[source] = (grouped[source] || 0) + 1;
  }
  return groupedToChartData(grouped);
}

/**
 * Of the leads created in the period, how many were converted to a deal that still exists. The overview card and the
 * leads report both show this. Without leads there is no rate: null.
 */
export async function getConversionRate(
  { dateFrom, dateTo }: Pick<ReportFilters, "dateFrom" | "dateTo">,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<{ leads: number; converted: number; rate: number | null }> {
  const where = { createdAt: { gte: dateFrom, lte: dateTo }, deletedAt: null, ...scope.lead };
  const [leads, converted] = await Promise.all([
    prismadb.crm_Leads.count({ where }),
    prismadb.crm_Leads.count({ where: { ...where, converted_opportunity_id: { not: null }, converted_opportunity: { deletedAt: null } } }),
  ]);
  return { leads, converted, rate: leads > 0 ? Math.round((converted / leads) * 100) : null };
}

export async function getNewContacts(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const contacts = await prismadb.crm_Contacts.findMany({
    where: { created_on: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.contact },
    select: { created_on: true },
  });
  return groupByMonth(contacts.map((c: { created_on: Date | null }) => ({ createdAt: c.created_on })));
}

export async function getContactsByAccount(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const contacts = await prismadb.crm_Contacts.findMany({
    where: { created_on: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.contact },
    select: { assigned_accounts: { select: { name: true } } },
  });
  const grouped: Record<string, number> = {};
  for (const c of contacts) {
    const name = c.assigned_accounts?.name ?? "Unassigned";
    grouped[name] = (grouped[name] || 0) + 1;
  }
  return groupedToChartData(grouped);
}
