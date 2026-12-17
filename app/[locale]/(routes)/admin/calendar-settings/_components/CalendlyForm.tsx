"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mappedErrorText } from "@/lib/list-action-error";
import { saveCalendlyAction, subscribeCalendlyWebhook } from "../_actions/calendly";

export function CalendlyForm(props: {
  hasToken: boolean;
  hasSigningKey: boolean;
  webhookUri: string | null;
}) {
  const t = useTranslations("AdminPage.calendar");
  const tc = useTranslations("Common");
  const tErr = useTranslations("DataTable");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [savePending, startSaveTransition] = useTransition();

  const handleSave = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startSaveTransition(async () => {
      const res = await saveCalendlyAction(formData);
      if (res.ok) {
        toast.success(t("saved"));
      } else {
        toast.error(res.error ? mappedErrorText(tErr, res.error, t("saveFailed")) : t("saveFailed"));
      }
    });
  };

  return (
    <div className="max-w-xl space-y-4 rounded-lg border p-4">
      <form onSubmit={handleSave} className="space-y-3">
        <div>
          <label className="text-sm font-medium">
            {t("apiToken")} {props.hasToken ? t("savedMark") : ""}
          </label>
          <Input name="apiToken" type="password" placeholder={t("apiTokenPlaceholder")} />
        </div>
        <div>
          <label className="text-sm font-medium">
            {t("signingKey")} {props.hasSigningKey ? t("savedMark") : ""}
          </label>
          <Input name="signingKey" type="password" placeholder={t("signingKeyPlaceholder")} />
        </div>
        <Button type="submit" disabled={savePending}>
          {savePending ? tc("savingData") : tc("save")}
        </Button>
      </form>

      <div className="border-t pt-4">
        <Button
          variant="secondary"
          disabled={pending || !props.hasToken}
          onClick={() =>
            startTransition(async () => {
              const res = await subscribeCalendlyWebhook();
              setMessage(res.ok ? t("subscribed") : res.error ? mappedErrorText(tErr, res.error, t("subscribeFailed")) : t("subscribeFailed"));
            })
          }
        >
          {props.webhookUri ? t("resubscribe") : t("subscribe")}
        </Button>
        {props.webhookUri && (
          <p className="mt-2 break-all text-xs text-muted-foreground">
            {t("activeSubscription")} {props.webhookUri}
          </p>
        )}
        {message && <p className="mt-2 text-sm">{message}</p>}
      </div>
    </div>
  );
}
