import { getTranslations } from "next-intl/server";
import { InvoicesTabs } from "./_components/InvoicesTabs";

export default async function InvoicesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = await getTranslations("InvoicesAdminPage.tabs");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("description")}
        </p>
      </div>
      <InvoicesTabs />
      {children}
    </div>
  );
}
