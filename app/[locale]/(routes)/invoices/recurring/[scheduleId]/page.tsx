import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Decimal } from "@prisma/client/runtime/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { vatTreatment, type UnitCode } from "@/lib/invoices/einvoice";
import { VatTreatmentText } from "../../components/vat-treatment";
import { InvoicesTable } from "../../components/invoices-table";
import { getScheduleById } from "../../data/get-schedules";
import { ScheduleActions } from "../components/schedule-actions";
import { ScheduleStatus } from "../components/schedule-status";

interface Props {
  params: Promise<{ scheduleId: string }>;
}

export default async function RecurringInvoicePage({ params }: Props) {
  const { scheduleId } = await params;
  const t = await getTranslations("InvoicesPage");
  const tEInvoice = await getTranslations("EInvoice");
  const locale = intlLocale(appLocale(await getLocale()));
  const schedule = await getScheduleById(scheduleId);
  if (!schedule) notFound();

  const day = (date: Date | null) => date?.toLocaleDateString(locale, { timeZone: "UTC" }) ?? "-";
  const money = (amount: { toString(): string }) =>
    formatCurrency(new Decimal(amount.toString()), schedule.currency, locale);
  const details: [string, ReactNode][] = [
    [t("recurring.frequency"), t(`recurring.frequencies.${schedule.frequency}`)],
    [t("recurring.startDate"), day(schedule.startDate)],
    [t("recurring.endDate"), day(schedule.endDate)],
    [t("recurring.nextInvoice"), schedule.paused ? "-" : day(schedule.nextRunDate)],
    [t("form.series"), schedule.series?.name ?? "-"],
    [t("totals.subtotal"), money(schedule.totals.subtotal)],
    [t("table.total"), money(schedule.totals.grandTotal)],
  ];
  const notes: [string, string | null][] = [
    [t("form.publicNotes"), schedule.publicNotes],
    [t("form.internalNotes"), schedule.internalNotes],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">
            {t("recurring.title")} – <bdi>{schedule.account.name}</bdi>
          </h1>
          <ScheduleStatus schedule={schedule} />
        </div>
        <ScheduleActions
          scheduleId={schedule.id}
          paused={schedule.paused}
          ended={schedule.nextRunDate === null}
        />
      </div>

      <Card>
        <CardContent className="grid gap-2 pt-6 text-sm sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div key={label} className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">{label}</span>
              <span>{value}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("form.lineItems")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("form.description")}</TableHead>
                <TableHead className="text-end">{t("form.quantity")}</TableHead>
                <TableHead className="text-end">{t("form.unitPrice")}</TableHead>
                <TableHead className="text-end">{t("form.discount")}</TableHead>
                <TableHead className="text-end">{t("form.taxRate")}</TableHead>
                <TableHead className="text-end">{t("form.total")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedule.lineItems.map((line) => (
                <TableRow key={line.id}>
                  <TableCell>{line.description}</TableCell>
                  <TableCell className="text-end font-mono">
                    {line.quantity.toString()}
                    {line.unitCode && (
                      <div className="font-sans text-xs text-muted-foreground">
                        {tEInvoice(`units.${line.unitCode as UnitCode}`)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-end font-mono">{money(line.unitPrice)}</TableCell>
                  <TableCell className="text-end">
                    {line.discountPercent.isZero() ? "-" : `${line.discountPercent}%`}
                  </TableCell>
                  <TableCell className="text-end">
                    {line.taxRate ? `${line.taxRate.name} (${line.taxRate.rate}%)` : "-"}
                    <VatTreatmentText {...vatTreatment(line)} />
                  </TableCell>
                  <TableCell className="text-end font-mono">{money(line.lineTotal)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {notes.map(
        ([label, text]) =>
          text && (
            <Card key={label}>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{label}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap">{text}</p>
              </CardContent>
            </Card>
          )
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("recurring.invoices")}</CardTitle>
        </CardHeader>
        <CardContent>
          <InvoicesTable invoices={JSON.parse(JSON.stringify(schedule.invoices))} />
        </CardContent>
      </Card>
    </div>
  );
}
