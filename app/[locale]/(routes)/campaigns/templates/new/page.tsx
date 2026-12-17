import { getTranslations } from "next-intl/server";
import TemplateEditorForm from "./components/TemplateEditorForm";

export default async function NewTemplatePage() {
  const t = await getTranslations("CampaignsPage.templateEditor");
  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">{t("newTitle")}</h1>
        <p className="text-muted-foreground">
          {t("newDescription")}
        </p>
      </div>
      <TemplateEditorForm />
    </div>
  );
}
