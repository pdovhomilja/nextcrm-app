"use client";

import { useLocale, useTranslations } from "next-intl";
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

const ACTION_LABELS: Record<string, string> = {
  CREATED: "Invoice created",
  ISSUED: "Invoice issued",
  SENT: "Invoice sent by email",
  EMAIL_SENT: "Invoice sent by email",
  PAYMENT_ADDED: "Payment recorded",
  PAYMENT_DELETED: "Payment deleted",
  CANCELLED: "Invoice cancelled",
  DUPLICATED: "Invoice duplicated",
  UPDATED: "Invoice updated",
  STATUS_CHANGED: "Status changed",
};

export function ActivityLog({ activities }: ActivityLogProps) {
  const t = useTranslations("InvoicesPage.pdfRegenerated");
  const locale = useLocale();

  if (activities.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-4">No activity yet</p>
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
                : (ACTION_LABELS[a.action] ?? a.action)}
              {a.action === "STATUS_CHANGED" && typeof a.meta?.to === "string" && (
                <>
                  {" "}
                  <StatusBadge status={a.meta.to} />
                </>
              )}
            </div>
            <p className="text-muted-foreground text-xs">
              <bdi>{new Date(a.createdAt).toLocaleString(locale)}</bdi>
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
