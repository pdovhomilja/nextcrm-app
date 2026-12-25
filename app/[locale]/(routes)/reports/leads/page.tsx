import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent } from "@/components/ui/card";
import { ReportPageLayout } from "@/components/reports/ReportPageLayout";
import { ReportChart } from "@/components/reports/ReportChart";
import { ReportTable } from "@/components/reports/ReportTable";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import { requireAuthenticated, getReportScope } from "@/lib/authz";
import { withMonthNames, withNames } from "@/lib/reports/shown-names";
import {
  getNewLeads,
  getLeadSources,
  getConversionRate,
  getNewContacts,
  getContactsByAccount,
} from "@/actions/reports/leads";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function LeadsReportPage({ searchParams }: Props) {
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

  const [newLeads, leadSources, conversion, newContacts, contactsByAccount] =
    await Promise.all([
      getNewLeads(filters, scope),
      getLeadSources(filters, scope),
      getConversionRate(filters, scope),
      getNewContacts(filters, scope),
      getContactsByAccount(filters, scope),
    ]);

  return (
    <ReportPageLayout
      title={t("leads.title")}
      description={t("leads.description")}
      category="leads"
      currentFilters={params.toString()}
    >
      <Card><CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{t("leads.conversionRate")}</p>
        <p className="text-2xl font-bold mt-1">{conversion.rate === null ? "—" : (conversion.rate / 100).toLocaleString(locale, { style: "percent" })}</p>
        <p className="text-xs text-muted-foreground mt-1">
          {t("leads.converted", { converted: conversion.converted, leads: conversion.leads })}
        </p>
        <p className="text-xs text-muted-foreground mt-1">{t("leads.conversionHint")}</p>
      </CardContent></Card>
      <ReportChart data={withMonthNames(newLeads, locale)} titleKey="newLeads" type="area" />
      <ReportChart data={withNames(leadSources, { Unknown: t("unknown") })} titleKey="leadSources" type="bar" />
      <ReportChart data={withMonthNames(newContacts, locale)} titleKey="newContacts" type="area" />
      <ReportTable data={withNames(contactsByAccount, { Unassigned: tTable("unassigned") })} titleKey="contactsByAccount" />
    </ReportPageLayout>
  );
}
