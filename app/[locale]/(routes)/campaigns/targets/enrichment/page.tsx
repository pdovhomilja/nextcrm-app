import { prismadb } from "@/lib/prisma";
import {
  requireAuthenticated,
  targetReadScopeWhere,
  AuthenticationError,
} from "@/lib/authz";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sparkles, RefreshCw } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { RetryEnrichmentButton } from "./RetryEnrichmentButton";
import { getLocale, getTranslations } from "next-intl/server";
import { enrichmentReason } from "@/lib/enrichment/reason-label";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { ALL_TARGET_PRESET_FIELDS, CONTACTS_OPTION } from "@/lib/enrichment/presets/target-fields";
import { fieldLabel } from "@/lib/enrichment/presets/field-label";

export const dynamic = "force-dynamic";

const STATUS_VARIANTS: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  PENDING:   "secondary",
  RUNNING:   "default",
  COMPLETED: "default",
  FAILED:    "destructive",
  SKIPPED:   "outline",
};

export default async function TargetEnrichmentJobsPage() {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) redirect("/sign-in");
    throw e;
  }

  const locale = await getLocale();
  const t = await getTranslations("Enrichment");
  const tTable = await getTranslations("DataTable");

  // Jobs on the records the caller can read.
  const records = await prismadb.crm_Target_Enrichment.findMany({
    where: { target: targetReadScopeWhere(user) },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      target: {
        select: { id: true, first_name: true, last_name: true, email: true },
      },
      triggered_by_user: {
        select: { name: true },
      },
    },
  });

  return (
    <div className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-orange-500" />
          <h1 className="text-2xl font-semibold">{t("jobs.targetsTitle")}</h1>
        </div>
        <Link href="." className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <RefreshCw className="h-4 w-4" />
          {t("jobs.refresh")}
        </Link>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {t("jobs.count", { count: records.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("jobs.target")}</TableHead>
                <TableHead>{tTable("columns.status")}</TableHead>
                <TableHead>{t("jobs.fields")}</TableHead>
                <TableHead>{t("jobs.started")}</TableHead>
                <TableHead>{t("jobs.by")}</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    {t("jobs.emptyTargets")}
                  </TableCell>
                </TableRow>
              )}
              {records.map((record) => (
                <TableRow key={record.id} className={record.status === "RUNNING" ? "bg-muted/30" : ""}>
                  <TableCell>
                    <Link
                      href={`/campaigns/targets/${record.target.id}`}
                      className="font-medium hover:underline"
                    >
                      {record.target.first_name} {record.target.last_name}
                    </Link>
                    {record.target.email && (
                      <div className="text-xs text-muted-foreground">{record.target.email}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANTS[record.status] ?? "secondary"}>
                      {t(`status.${record.status}`)}
                    </Badge>
                    {record.error && (
                      <div className="text-xs text-muted-foreground mt-1 max-w-[200px] truncate" title={enrichmentReason(t, record.error)}>
                        {enrichmentReason(t, record.error)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {record.fields.map((name) => fieldLabel(t, [...ALL_TARGET_PRESET_FIELDS, CONTACTS_OPTION], name)).join(", ")}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                    {formatDistanceToNowStrict(record.createdAt, {
                      addSuffix: true,
                      locale: dateFnsLocale(locale),
                    })}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {record.triggered_by_user?.name ?? "—"}
                  </TableCell>
                  <TableCell>
                    {record.status === "FAILED" && (
                      <RetryEnrichmentButton
                        targetId={record.target.id}
                        fields={record.fields}
                      />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
