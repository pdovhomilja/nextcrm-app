import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Decimal } from "@prisma/client/runtime/client";
import { Plus } from "lucide-react";
import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { getSchedules } from "../data/get-schedules";
import { ScheduleStatus } from "./components/schedule-status";

export default async function RecurringInvoicesPage() {
  const t = await getTranslations("InvoicesPage");
  const locale = intlLocale(appLocale(await getLocale()));
  const schedules = await getSchedules();

  return (
    <Container title={t("recurring.title")} description={t("recurring.description")}>
      <div className="flex justify-end mb-4">
        <Link href="/invoices/recurring/new">
          <Button>
            <Plus className="me-2 h-4 w-4" />
            {t("recurring.new")}
          </Button>
        </Link>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("table.account")}</TableHead>
            <TableHead>{t("recurring.frequency")}</TableHead>
            <TableHead>{t("recurring.nextInvoice")}</TableHead>
            <TableHead>{t("table.total")}</TableHead>
            <TableHead>{t("table.status")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {schedules.map((schedule) => (
            <TableRow key={schedule.id}>
              <TableCell>
                <Link
                  href={`/invoices/recurring/${schedule.id}`}
                  className="font-medium text-primary hover:underline"
                >
                  {schedule.account.name}
                </Link>
              </TableCell>
              <TableCell>{t(`recurring.frequencies.${schedule.frequency}`)}</TableCell>
              <TableCell>
                {schedule.nextRunDate && !schedule.paused
                  ? schedule.nextRunDate.toLocaleDateString(locale, { timeZone: "UTC" })
                  : "-"}
              </TableCell>
              <TableCell className="font-mono">
                {formatCurrency(new Decimal(schedule.grandTotal), schedule.currency, locale)}
              </TableCell>
              <TableCell>
                <ScheduleStatus schedule={schedule} />
              </TableCell>
            </TableRow>
          ))}
          {schedules.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                {t("recurring.empty")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Container>
  );
}
