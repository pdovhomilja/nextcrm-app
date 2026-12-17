import { getTranslations } from "next-intl/server";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { isolate } from "@/i18n/isolate";

type Step = {
  id: string;
  order: number;
  subject: string;
  send_to: string;
  scheduled_at: Date | null;
  sent_at: Date | null;
  delay_days: number;
  template: { name: string } | null;
  sends: Array<{ status: string; opened_at: Date | null }>;
};

export default async function StepsTimeline({ steps }: { steps: Step[] }) {
  const t = await getTranslations("CampaignsPage.detail.steps");
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      {steps.map((step, i) => {
        const sent = step.sends.filter((s) =>
          ["sent", "delivered"].includes(s.status)
        ).length;
        const opened = step.sends.filter((s) => s.opened_at != null).length;
        const openRate = sent > 0 ? Math.round((opened / sent) * 100) : 0;

        return (
          <div
            key={step.id}
            className="flex items-center gap-4 p-4 border rounded-lg bg-background"
          >
            <div className="flex items-center justify-center w-8 h-8 rounded-full bg-primary text-primary-foreground text-sm font-medium flex-shrink-0">
              {i + 1}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm">
                {i === 0 ? t("initialSend") : t("followUp", { n: i })} — {step.subject}
              </div>
              <div className="text-xs text-muted-foreground">
                {isolate(t("template", { name: step.template?.name ?? "—" }), step.template?.name ?? "—")} &middot;{" "}
                {step.delay_days > 0 ? t("delayDays", { days: step.delay_days }) : t("initial")} &middot;{" "}
                {step.send_to === "non_openers" ? t("nonOpeners") : t("allRecipients")}
              </div>
            </div>
            <div className="text-end text-xs text-muted-foreground flex-shrink-0">
              {step.sent_at ? (
                <div className="text-green-600">
                  {isolate(t("sentOn", { date: formatInAppTimeZone(step.sent_at, "YYYY-MM-DD") }), formatInAppTimeZone(step.sent_at, "YYYY-MM-DD"))}
                </div>
              ) : step.scheduled_at ? (
                <div className="text-blue-600">
                  {isolate(t("scheduledOn", { date: formatInAppTimeZone(step.scheduled_at, "YYYY-MM-DD") }), formatInAppTimeZone(step.scheduled_at, "YYYY-MM-DD"))}
                </div>
              ) : (
                <div>{t("pending")}</div>
              )}
              {sent > 0 && (
                <div>
                  {t("sentOpens", { sent, rate: openRate })}
                </div>
              )}
            </div>
          </div>
        );
      })}
      {steps.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}
    </div>
  );
}
