import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent } from "@/components/ui/card";
import { ReportPageLayout } from "@/components/reports/ReportPageLayout";
import { ReportChart } from "@/components/reports/ReportChart";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import { redirect } from "next/navigation";
import { requireAuthenticated, getReportScope } from "@/lib/authz";
import { APP_ROLES } from "@/lib/authz/roles";
import { withMonthNames, withNames } from "@/lib/reports/shown-names";
import {
  getActiveUsersByYear,
  getActiveUsersLifetime,
  getUserGrowth,
  getUsersByRole,
} from "@/actions/reports/users";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function UsersReportPage({ searchParams }: Props) {
  // Same rule as the CSV/PDF export: the user directory is not for role "user".
  if (!getReportScope(await requireAuthenticated()).allowUserDirectory) {
    redirect("/reports");
  }
  const resolvedParams = await searchParams;
  const params = new URLSearchParams(
    Object.entries(resolvedParams).filter(
      (entry): entry is [string, string] => entry[1] !== undefined
    )
  );
  const filters = parseSearchParamsToFilters(params);
  const t = await getTranslations("ReportsPage");
  const locale = await getLocale();
  const tRole = await getTranslations("ProfilePage.hero.roles");

  const [activeByYear, totalActive, userGrowth, usersByRole] = await Promise.all([
    getActiveUsersByYear(),
    getActiveUsersLifetime(),
    getUserGrowth(filters),
    getUsersByRole(filters),
  ]);

  // The query capitalizes the role names.
  const roles = Object.fromEntries(APP_ROLES.map((role) => [role[0].toUpperCase() + role.slice(1), tRole(role)]));

  return (
    <ReportPageLayout
      title={t("users.title")}
      description={t("users.description")}
      category="users"
      currentFilters={params.toString()}
    >
      <Card><CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{t("users.totalActive")}</p>
        <p className="text-2xl font-bold mt-1">{totalActive.toLocaleString(locale)}</p>
      </CardContent></Card>
      <ReportChart data={activeByYear} titleKey="activeByYear" type="bar" />
      <ReportChart data={withMonthNames(userGrowth, locale)} titleKey="userGrowth" type="area" />
      <ReportChart data={withNames(usersByRole, roles)} titleKey="usersByRole" type="pie" />
    </ReportPageLayout>
  );
}
