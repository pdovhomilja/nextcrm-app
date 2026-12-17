import { getTranslations } from "next-intl/server";
import { WizardShell } from "./components/WizardShell";
import { getTemplates } from "@/actions/campaigns/templates/get-templates";
import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, targetListReadScopeWhere } from "@/lib/authz";

export default async function NewCampaignPage() {
  const t = await getTranslations("CampaignsPage.wizard");
  const user = await requireAuthenticated();
  const [templates, targetLists] = await Promise.all([
    getTemplates(),
    prismadb.crm_TargetLists.findMany({
      where: { status: true, ...targetListReadScopeWhere(user) },
      orderBy: { name: "asc" },
      include: { _count: { select: { targets: { where: { target: { deletedAt: null } } } } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <WizardShell templates={templates} targetLists={targetLists} />
    </div>
  );
}
