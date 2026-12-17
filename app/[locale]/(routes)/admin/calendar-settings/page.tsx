import { getCalendlySettings } from "@/lib/crm/calendar/calendly-settings";
import { CalendlyForm } from "./_components/CalendlyForm";
import { requireRole } from "@/lib/authz";
import { getTranslations } from "next-intl/server";

export default async function CalendarSettingsPage() {
  await requireRole(["admin"]);
  const t = await getTranslations("AdminPage.calendar");
  const tMenu = await getTranslations("AppShell.adminMenu");
  const settings = await getCalendlySettings();

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">{tMenu("calendarSettings")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("description")}
        </p>
      </div>
      <CalendlyForm
        hasToken={Boolean(settings.apiToken)}
        hasSigningKey={Boolean(settings.signingKey)}
        webhookUri={settings.webhookUri}
      />
    </div>
  );
}
