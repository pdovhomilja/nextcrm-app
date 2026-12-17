import { getSession } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { isolate } from "@/i18n/isolate";
import { getLocale, getTranslations } from "next-intl/server";
import { Decimal } from "@prisma/client/runtime/client";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";

import Container from "../../../components/ui/Container";
import { getUserCRMTasks } from "@/actions/crm/tasks/get-user-tasks";
import { getUserLeads } from "@/actions/crm/get-user-leads";
import { getUserOpportunities } from "@/actions/crm/get-user-opportunities";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const UserDashboardPage = async () => {
  const session = await getSession();
  const t = await getTranslations("CrmDashboardPage");
  const tCols = await getTranslations("DataTable.columns");
  const tCommon = await getTranslations("Common");
  const tRep = await getTranslations("ReportsPage");
  const tDash = await getTranslations("DashboardPage");
  const tTaskStatus = await getTranslations("ProjectsPage.tasks.status");
  const locale = intlLocale(appLocale(await getLocale()));

  if (!session) {
    redirect("/auth/signin");
  }

  const [tasks, leads, opportunities] = await Promise.all([
    getUserCRMTasks(session.user.id),
    getUserLeads(session.user.id),
    getUserOpportunities(session.user.id),
  ]);

  const openTasks = tasks.filter((task) => task.taskStatus === "ACTIVE");
  const openLeads = leads;
  const activeOpportunities = opportunities.filter(
    (o) => o.status === "ACTIVE"
  );

  return (
    <Container
      title={isolate(t("userTitle", { name: session.user.name }), session.user.name)}
      description={t("userDescription")}
    >
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("totalTasks")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{tasks.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {tRep("kpi.openTasks")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{openTasks.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("myLeads")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{openLeads.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("activeOpportunities")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {activeOpportunities.length}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Tasks */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tDash("myTasks")}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {tasks.length === 0 ? (
              <p className="text-sm text-muted-foreground px-6 pb-4">
                {t("noTasks")}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tCols("title")}</TableHead>
                    <TableHead>{tCols("priority")}</TableHead>
                    <TableHead>{tCols("status")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tasks.slice(0, 8).map((task) => (
                    <TableRow key={task.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/crm/tasks/viewtask/${task.id}`}
                          className="hover:underline"
                        >
                          {task.title}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            task.priority === "high"
                              ? "destructive"
                              : "outline"
                          }
                        >
                          {["low", "normal", "medium", "high", "critical"].includes(task.priority) ? tCommon(task.priority as "low") : task.priority}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            task.taskStatus === "ACTIVE"
                              ? "default"
                              : "secondary"
                          }
                        >
                          {["ACTIVE", "PENDING", "COMPLETE"].includes(task.taskStatus ?? "") ? tTaskStatus(task.taskStatus as "ACTIVE") : task.taskStatus}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Opportunities */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("myOpportunities")}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {opportunities.length === 0 ? (
              <p className="text-sm text-muted-foreground px-6 pb-4">
                {t("noOpportunities")}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tCols("name")}</TableHead>
                    <TableHead>{tCols("stage")}</TableHead>
                    <TableHead>{tCols("budget")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {opportunities.slice(0, 8).map((opp) => (
                    <TableRow key={opp.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/crm/opportunities/${opp.id}`}
                          className="hover:underline"
                        >
                          {opp.name ?? "—"}
                        </Link>
                      </TableCell>
                      <TableCell>
                        {opp.assigned_sales_stage?.name ?? "—"}
                      </TableCell>
                      <TableCell>
                        {opp.budget ? formatCurrency(new Decimal(opp.budget.toString()), opp.currency ?? "USD", locale) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* Leads */}
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">{t("myLeads")}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {leads.length === 0 ? (
              <p className="text-sm text-muted-foreground px-6 pb-4">
                {t("noLeads")}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tCols("name")}</TableHead>
                    <TableHead>{tCols("company")}</TableHead>
                    <TableHead>{tCols("email")}</TableHead>
                    <TableHead>{tCols("status")}</TableHead>
                    <TableHead>{tCols("source")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.slice(0, 10).map((lead) => (
                    <TableRow key={lead.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/crm/leads/${lead.id}`}
                          className="hover:underline"
                        >
                          {[lead.firstName, lead.lastName]
                            .filter(Boolean)
                            .join(" ")}
                        </Link>
                      </TableCell>
                      <TableCell>{lead.company ?? "—"}</TableCell>
                      <TableCell>{lead.email ?? "—"}</TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {"—"}
                        </Badge>
                      </TableCell>
                      <TableCell>{"—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </Container>
  );
};

export default UserDashboardPage;
