"use client";

import { useTranslations } from "next-intl";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { isolate } from "@/i18n/isolate";
import { StatusBadge } from "../../components/status-badge";

interface Activity {
  id: string;
  action: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
  actor: { name: string | null } | null;
}

interface ActivityLogProps {
  activities: Activity[];
}

const ACTION_KEYS = {
  CREATED: "activityCreated",
  CREATED_BY_SCHEDULE: "activityCreatedBySchedule",
  ISSUED: "issued",
  SENT: "activitySent",
  EMAIL_SENT: "activitySent",
  PAYMENT_ADDED: "activityPaymentAdded",
  PAYMENT_DELETED: "activityPaymentDeleted",
  CANCELLED: "cancelled",
  DUPLICATED: "duplicated",
  UPDATED: "activityUpdated",
  STATUS_CHANGED: "activityStatusChanged",
  REMINDER_SENT: "activityReminderSent",
  REMINDERS_PAUSED: "activityRemindersPaused",
  REMINDERS_RESUMED: "activityRemindersResumed",
} as const;

export function ActivityLog({ activities }: ActivityLogProps) {
  const t = useTranslations("InvoicesPage.pdfRegenerated");
  const td = useTranslations("InvoiceDetail");

  if (activities.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-4">{td("noActivity")}</p>
    );
  }

  return (
    <div className="space-y-3">
      {activities.map((a) => (
        <div key={a.id} className="flex items-start gap-3">
          <div className="w-2 h-2 mt-2 rounded-full bg-primary flex-shrink-0" />
          <div className="text-sm">
            <div className="font-medium">
              {a.action === "PDF_REGENERATED"
                ? t("title")
                : a.action in ACTION_KEYS
                  ? td(ACTION_KEYS[a.action as keyof typeof ACTION_KEYS])
                  : a.action}
              {a.action === "STATUS_CHANGED" && typeof a.meta?.to === "string" && (
                <>
                  {" "}
                  <StatusBadge status={a.meta.to} />
                </>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              <bdi>{formatInAppTimeZone(a.createdAt, "YYYY-MM-DD HH:mm")}</bdi>
              {a.actor?.name && (
                <>
                  {" · "}
                  <bdi>{a.actor.name}</bdi>
                </>
              )}
            </p>
            {a.action === "PDF_REGENERATED" && (
              <p className="text-muted-foreground text-xs break-all">
                {typeof a.meta?.previousKey === "string" && (
                  <>
                    {isolate(t("previousFile", { key: a.meta.previousKey }), a.meta.previousKey)}
                    <br />
                  </>
                )}
                {isolate(t("newFile", { key: String(a.meta?.key) }), String(a.meta?.key))}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
