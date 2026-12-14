import { getLocale, getTranslations } from "next-intl/server";
import { crm_Activity_Type } from "@prisma/client";
import { Card, CardContent } from "@/components/ui/card";
import { ReportPageLayout } from "@/components/reports/ReportPageLayout";
import { ReportChart } from "@/components/reports/ReportChart";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import { requireAuthenticated, getReportScope } from "@/lib/authz";
import { withMonthNames, withNames } from "@/lib/reports/shown-names";
import {
  getTasksCreatedCompleted,
  getOverdueTasks,
  getTasksByAssignee,
  getActivitiesByType,
} from "@/actions/reports/activity";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function ActivityReportPage({ searchParams }: Props) {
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

  const [tasksData, overdue, tasksByAssignee, activitiesByType] = await Promise.all([
    getTasksCreatedCompleted(filters, scope),
    getOverdueTasks(filters, scope),
    getTasksByAssignee(filters, scope),
    getActivitiesByType(filters, scope),
  ]);

  const taskChartData = withMonthNames(tasksData, locale).map((d) => ({
    name: d.name,
    Created: d.created,
    Completed: d.completed,
  }));
  const activityTypes = Object.fromEntries(Object.values(crm_Activity_Type).map((type) => [type, t(`activityTypes.${type}`)]));

  return (
    <ReportPageLayout
      title={t("activity.title")}
      description={t("activity.description")}
      category="activity"
      currentFilters={params.toString()}
    >
      <Card><CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{t("activity.overdueTasks")}</p>
        <p className="text-2xl font-bold mt-1 text-red-500">{overdue.toLocaleString(locale)}</p>
      </CardContent></Card>
      <ReportChart
        data={taskChartData as never}
        titleKey="tasksCreatedCompleted"
        type="bar"
        categories={["Created", "Completed"]}
      />
      <ReportChart data={withNames(tasksByAssignee, { Unassigned: tTable("unassigned") })} titleKey="tasksByAssignee" type="bar" />
      <ReportChart data={withNames(activitiesByType, activityTypes)} titleKey="activitiesByType" type="bar" />
    </ReportPageLayout>
  );
}
