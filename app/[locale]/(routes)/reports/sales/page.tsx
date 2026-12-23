import { getLocale, getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { getDefaultCurrency } from "@/lib/currency";
import { Card, CardContent } from "@/components/ui/card";
import { ReportPageLayout } from "@/components/reports/ReportPageLayout";
import { ReportChart } from "@/components/reports/ReportChart";
import { ForecastTable } from "@/components/reports/ForecastTable";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import { requireAuthenticated, getReportScope } from "@/lib/authz";
import { withMonthNames, withNames } from "@/lib/reports/shown-names";
import {
  getRevenue,
  getPipelineValue,
  getForecastByMonth,
  getOppsByStage,
  getOppsByMonth,
  getWinLossRate,
  getAvgDealSize,
  getSalesCycleLength,
} from "@/actions/reports/sales";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function SalesReportPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const params = new URLSearchParams(
    Object.entries(resolvedParams).filter(
      (entry): entry is [string, string] => entry[1] !== undefined
    )
  );
  const filters = parseSearchParamsToFilters(params);
  const scope = getReportScope(await requireAuthenticated());
  const t = await getTranslations("ReportsPage");
  const locale = await getLocale();
  const tTable = await getTranslations("DataTable");

  const cookieStore = await cookies();
  const defaultCurrency = await getDefaultCurrency();
  const displayCurrency = cookieStore.get("display_currency")?.value || defaultCurrency;
  // The currency once, as the overview cards show it (formatCurrency would add the code after the symbol).
  const money = (value: number) =>
    new Intl.NumberFormat(locale, { style: "currency", currency: displayCurrency, maximumFractionDigits: 0 }).format(value);

  const [revenue, pipeline, forecast, oppsByStage, oppsByMonth, winLoss, avgDeal, cycleLength] =
    await Promise.all([
      getRevenue(filters, displayCurrency, scope),
      getPipelineValue(filters, displayCurrency, scope),
      getForecastByMonth(filters, displayCurrency, scope),
      getOppsByStage(filters, scope),
      getOppsByMonth(filters, scope),
      getWinLossRate(filters, scope),
      getAvgDealSize(filters, displayCurrency, scope),
      getSalesCycleLength(filters, scope),
    ]);

  return (
    <ReportPageLayout
      title={t("sales.title")}
      description={t("sales.description")}
      category="sales"
      currentFilters={params.toString()}
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t("sales.revenue")}</p>
          <p className="text-2xl font-bold mt-1">{money(revenue)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t("sales.pipeline")}</p>
          <p className="text-2xl font-bold mt-1">{money(pipeline)}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t("sales.avgDeal")}</p>
          <p className="text-2xl font-bold mt-1">{money(avgDeal)}</p>
        </CardContent></Card>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t("sales.winRate")}</p>
          <p className="text-2xl font-bold mt-1">{(winLoss.rate / 100).toLocaleString(locale, { style: "percent" })}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">{t("sales.cycleLength")}</p>
          <p className="text-2xl font-bold mt-1">{t("sales.days", { count: cycleLength })}</p>
        </CardContent></Card>
      </div>
      <ForecastTable rows={forecast} money={money} />
      <ReportChart data={withNames(oppsByStage, { Unassigned: tTable("unassigned") })} titleKey="oppsByStage" type="bar" />
      <ReportChart data={withMonthNames(oppsByMonth, locale)} titleKey="oppsByMonth" type="area" />
    </ReportPageLayout>
  );
}
