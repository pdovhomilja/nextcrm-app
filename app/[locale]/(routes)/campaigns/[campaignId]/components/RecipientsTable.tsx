"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";

type Send = {
  id: string;
  email: string;
  status: string;
  opened_at: Date | null;
  clicked_at: Date | null;
  unsubscribed_at: Date | null;
  sent_at: Date | null;
  target: { first_name: string | null; last_name: string | null } | null;
};

const STATUS_COLORS: Record<string, string> = {
  queued: "text-gray-500",
  sending: "text-gray-500",
  sent: "text-blue-600",
  delivered: "text-green-600",
  bounced: "text-red-600",
  failed: "text-red-600",
  unknown: "text-amber-600",
};

const STATUS_KEYS = {
  queued: "recipientStatus.queued",
  sending: "recipientStatus.sending",
  sent: "recipientStatus.sent",
  delivered: "recipientStatus.delivered",
  bounced: "recipientStatus.bounced",
  failed: "recipientStatus.failed",
  unknown: "sendUnknown",
} as const;

// A recipient has a row per email. `total` also counts those a campaign has no send for yet.
export default function RecipientsTable({ sends, total }: { sends: Send[]; total: number }) {
  const t = useTranslations("CampaignsPage");
  const tTable = useTranslations("DataTable");
  const statusLabel = (s: string) => (s in STATUS_KEYS ? t(STATUS_KEYS[s as keyof typeof STATUS_KEYS]) : s);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filtered = sends.filter((s) => {
    const name =
      `${s.target?.first_name ?? ""} ${s.target?.last_name ?? ""}`.toLowerCase();
    const matchesSearch =
      !search ||
      name.includes(search.toLowerCase()) ||
      s.email.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "all" || s.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("recipients")}</h2>
      <div className="flex gap-2">
        <Input
          placeholder={t("detail.recipients.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <select
          className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          {["all", "queued", "sending", "sent", "delivered", "bounced", "failed", "unknown"].map((s) => (
            <option key={s} value={s}>
              {s === "all" ? t("allStatuses") : statusLabel(s)}
            </option>
          ))}
        </select>
      </div>
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              {[tTable("columns.name"), t("detail.recipients.email"), tTable("columns.status"), t("detail.recipients.opened"), t("detail.recipients.clicked"), t("recipientStatus.bounced")].map((h) => (
                <th
                  key={h}
                  className="px-3 py-2 text-start font-medium text-muted-foreground"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((s) => (
              <tr key={s.id} className="border-t hover:bg-muted/20">
                <td className="px-3 py-2">
                  {s.target
                    ? `${s.target.first_name ?? ""} ${s.target.last_name ?? ""}`.trim() || "—"
                    : "—"}
                </td>
                <td className="px-3 py-2 text-muted-foreground">{s.email}</td>
                <td className={`px-3 py-2 font-medium ${STATUS_COLORS[s.status] ?? ""}`}>
                  {statusLabel(s.status)}
                </td>
                <td className="px-3 py-2">{s.opened_at ? "✓" : "–"}</td>
                <td className="px-3 py-2">{s.clicked_at ? "✓" : "–"}</td>
                <td className="px-3 py-2">{s.status === "bounced" ? "✓" : "–"}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  {t("detail.recipients.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("detail.recipients.count", { shown: new Set(filtered.map((s) => s.email)).size, total })}
      </p>
    </div>
  );
}
