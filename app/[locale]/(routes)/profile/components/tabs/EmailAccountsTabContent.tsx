import { getFormatter, getTranslations } from "next-intl/server";
import { getEmailAccounts } from "@/actions/emails/accounts";
import { EmailAccountsList } from "../EmailAccountsList";

export async function EmailAccountsTabContent() {
  const t = await getTranslations("ProfilePage.emailAccounts");
  const format = await getFormatter();
  // Formatted here, because the server and the browser may differ in time zone and in their date formats.
  const accounts = (await getEmailAccounts()).map((account) => ({
    ...account,
    lastSynced:
      account.lastSyncedAt &&
      format.dateTime(account.lastSyncedAt, {
        year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
      }),
  }));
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
