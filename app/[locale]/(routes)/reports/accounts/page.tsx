import { getLocale, getTranslations } from "next-intl/server";
import { ReportPageLayout } from "@/components/reports/ReportPageLayout";
import { ReportChart } from "@/components/reports/ReportChart";
import { ReportTable } from "@/components/reports/ReportTable";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import { requireAuthenticated, getReportScope } from "@/lib/authz";
import { withMonthNames, withNames } from "@/lib/reports/shown-names";
import {
  getNewAccounts,
  getAccountsByIndustry,
  getTopAccountsByRevenue,
  getAccountsBySize,
} from "@/actions/reports/accounts";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function AccountsReportPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const params = new URLSearchParams(
    Object.entries(resolvedParams).filter(
      (entry): entry is [string, string] => entry[1] !== undefined
    )
  );
  const filters = parseSearchParamsToFilters(params);
  const scope = getReportScope(await requireAuthenticated());
  const t = await getTranslations("ReportsPage");
  const v = await getTranslations("Validation");
  const locale = await getLocale();

  const [newAccounts, byIndustry, topByRevenue, bySize] = await Promise.all([
    getNewAccounts(filters, scope),
    getAccountsByIndustry(filters, scope),
    getTopAccountsByRevenue(filters, scope),
    getAccountsBySize(filters, scope),
  ]);

  return (
    <ReportPageLayout
      title={t("accounts.title")}
      description={t("accounts.description")}
      category="accounts"
      currentFilters={params.toString()}
    >
      <ReportChart data={withMonthNames(newAccounts, locale)} titleKey="newAccounts" type="area" />
      <ReportChart data={withNames(byIndustry, { Unknown: t("unknown") })} titleKey="byIndustry" type="bar" />
      <ReportTable
        data={topByRevenue.rows}
        titleKey="topByRevenue"
        note={topByRevenue.unclear > 0 ? `${t("accounts.unclearRevenue", { count: topByRevenue.unclear })} ${v("amount")}` : undefined}
      />
      <ReportChart data={withNames(bySize, { Unknown: t("unknown") })} titleKey="bySize" type="bar" />
    </ReportPageLayout>
  );
}
