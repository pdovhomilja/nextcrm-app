import { getTranslations } from "next-intl/server";
import { getEmailAccounts } from "@/actions/emails/accounts";
import { EmailAccountsList } from "../EmailAccountsList";

export async function EmailAccountsTabContent() {
  const t = await getTranslations("ProfilePage.emailAccounts");
  const accounts = await getEmailAccounts();
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-5">
        <h3 className="mb-4 text-sm font-semibold text-card-foreground">
          {t("title")}
        </h3>
        <EmailAccountsList accounts={accounts} />
      </div>
    </div>
  );
}
