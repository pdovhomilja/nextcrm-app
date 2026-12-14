import { getTranslations } from "next-intl/server";
import { getConfigValues } from "./_actions/crm-settings";
import { CrmSettingsTabs } from "./_components/CrmSettingsTabs";

export default async function CrmSettingsPage() {
  const [
    industries,
    contactTypes,
    leadSources,
    leadStatuses,
    leadTypes,
    opportunityTypes,
    salesStages,
  ] = await Promise.all([
    getConfigValues("industry"),
    getConfigValues("contactType"),
    getConfigValues("leadSource"),
    getConfigValues("leadStatus"),
    getConfigValues("leadType"),
    getConfigValues("opportunityType"),
    getConfigValues("salesStage"),
  ]);

  const t = await getTranslations("AdminPage.crmSettings");
  const tMenu = await getTranslations("AppShell.adminMenu");

  const tabs = [
    { key: "industry" as const,        label: t("tabs.industry"),        values: industries },
    { key: "contactType" as const,     label: t("tabs.contactType"),     values: contactTypes },
    { key: "leadSource" as const,      label: t("tabs.leadSource"),      values: leadSources },
    { key: "leadStatus" as const,      label: t("tabs.leadStatus"),     values: leadStatuses },
    { key: "leadType" as const,        label: t("tabs.leadType"),        values: leadTypes },
    { key: "opportunityType" as const, label: t("tabs.opportunityType"), values: opportunityTypes },
    { key: "salesStage" as const,      label: t("tabs.salesStage"),      values: salesStages },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{tMenu("crmSettings")}</h1>
        <p className="text-muted-foreground text-sm mt-1">
          {t("description")}
        </p>
      </div>
      <CrmSettingsTabs tabs={tabs} />
    </div>
  );
}
