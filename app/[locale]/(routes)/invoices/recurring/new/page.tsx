import { getTranslations } from "next-intl/server";
import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { getScheduleFormOptions } from "../../data/get-schedules";
import { ScheduleForm } from "../components/schedule-form";

export default async function NewRecurringInvoicePage() {
  const t = await getTranslations("InvoicesPage.recurring");
  const options = await getScheduleFormOptions();

  return (
    <Container title={t("new")} description={t("description")}>
      <ScheduleForm {...options} />
    </Container>
  );
}
