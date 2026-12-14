import { prismadb } from "@/lib/prisma";
import type { ReportFilters, ChartDataPoint } from "./types";
import { groupedToChartData, CAMPAIGN_NOT_DELETED } from "./types";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import { campaignStatusWhere, countShownSends } from "@/lib/campaigns/recipient-count";
import { getReportScope } from "@/lib/authz/scopes/report-scope";

const DEFAULT_SCOPE: ReportScope = getReportScope({ id: "", role: "manager" });

export async function getCampaignPerformance(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<{
  sent: number; opened: number; clicked: number; openRate: number; clickRate: number;
}> {
  // Sends are scoped through their parent campaign; a deleted campaign's sends drop out.
  const dateFilter = {
    sent_at: { gte: filters.dateFrom, lte: filters.dateTo },
    status: "sent",
    campaign: { AND: [scope.campaign, CAMPAIGN_NOT_DELETED] },
  };
  const sent = await prismadb.crm_campaign_sends.count({ where: dateFilter });
  const opened = await prismadb.crm_campaign_sends.count({ where: { ...dateFilter, opened_at: { not: null } } });
  const clicked = await prismadb.crm_campaign_sends.count({ where: { ...dateFilter, clicked_at: { not: null } } });
  return {
    sent, opened, clicked,
    openRate: sent > 0 ? Math.round((opened / sent) * 100) : 0,
    clickRate: sent > 0 ? Math.round((clicked / sent) * 100) : 0,
  };
}

export async function getCampaignROI(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const campaigns = await prismadb.crm_campaigns.findMany({
    where: { created_on: { gte: filters.dateFrom, lte: filters.dateTo }, AND: [CAMPAIGN_NOT_DELETED, { OR: ["sent", "sending"].map((s) => campaignStatusWhere(scope.seesOptOuts, s)) }], ...scope.campaign },
    select: { id: true, name: true },
  });
  const sends = await countShownSends(scope, campaigns.map((c) => c.id));
  return campaigns.map((c) => ({ name: c.name, Number: sends.get(c.id) ?? 0 }));
}

export async function getTopTemplates(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const campaigns = await prismadb.crm_campaigns.findMany({
    where: { created_on: { gte: filters.dateFrom, lte: filters.dateTo }, AND: [CAMPAIGN_NOT_DELETED], ...scope.campaign },
    select: { id: true, template: { select: { name: true } } },
  });
  const sends = await countShownSends(scope, campaigns.map((c) => c.id));
  return campaigns
    .map((c) => ({ template: c.template, Number: sends.get(c.id) ?? 0 }))
    .sort((a, b) => b.Number - a.Number)
    .slice(0, 10)
    .flatMap(({ template, Number }) => (template ? [{ name: template.name, Number }] : []));
}

export async function getTargetListGrowth(
  filters: ReportFilters,
  scope: ReportScope = DEFAULT_SCOPE,
): Promise<ChartDataPoint[]> {
  const lists = await prismadb.crm_TargetLists.findMany({
    where: { created_on: { gte: filters.dateFrom, lte: filters.dateTo }, deletedAt: null, ...scope.targetList },
    select: { created_on: true, _count: { select: { targets: { where: { target: { deletedAt: null } } } } } },
  });
  const grouped: Record<string, number> = {};
  for (const l of lists) {
    if (!l.created_on) continue;
    const d = new Date(l.created_on);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    grouped[key] = (grouped[key] || 0) + l._count.targets;
  }
  return groupedToChartData(grouped, true);
}
