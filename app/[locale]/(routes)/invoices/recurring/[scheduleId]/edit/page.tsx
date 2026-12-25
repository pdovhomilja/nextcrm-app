import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { einvoiceInputs } from "@/lib/invoices/einvoice";
import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { getScheduleById, getScheduleFormOptions, hasScheduledInvoice } from "../../../data/get-schedules";
import { ScheduleForm } from "../../components/schedule-form";

interface Props {
  params: Promise<{ scheduleId: string }>;
}

export default async function EditRecurringInvoicePage({ params }: Props) {
  const { scheduleId } = await params;
  const t = await getTranslations("InvoicesPage.recurring");
  const schedule = await getScheduleById(scheduleId);
  if (!schedule) notFound();
  const [options, datesFixed] = await Promise.all([getScheduleFormOptions(), hasScheduledInvoice(scheduleId)]);

  return (
    <Container title={t("edit")} description={t("description")}>
      <ScheduleForm
        {...options}
        initialData={{
          id: schedule.id,
          datesFixed,
          // Resume skips the missed dates of a paused one anyway
          nextDate: (!schedule.paused && schedule.nextRunDate?.toISOString().slice(0, 10)) || null,
          accountId: schedule.accountId,
          seriesId: schedule.seriesId,
          currency: schedule.currency,
          frequency: schedule.frequency,
          startDate: schedule.startDate.toISOString().slice(0, 10),
          endDate: schedule.endDate?.toISOString().slice(0, 10) ?? "",
          publicNotes: schedule.publicNotes ?? "",
          internalNotes: schedule.internalNotes ?? "",
          lineItems: schedule.lineItems.map((line) => ({
            productId: line.productId ?? "",
            description: line.description,
            quantity: line.quantity.toNumber(),
            unitPrice: line.unitPrice.toNumber(),
            discountPercent: line.discountPercent.toNumber(),
            taxRateId: line.taxRateId ?? "",
            ...einvoiceInputs(line),
          })),
        }}
      />
    </Container>
  );
}
