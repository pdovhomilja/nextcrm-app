"use client";
import React, { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { auditLabel } from "@/lib/audit-label";
import { RESTORABLE_MODELS } from "@/lib/audit-log-restored";

interface AuditEntry {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  changes: unknown;
  createdAt: Date;
  user: { id: string; name: string | null; avatar: string | null } | null;
  /** Set on a `deleted` row whose record is live again (crm#629). */
  restored?: { at: Date | null; by: string | null } | null;
}

interface AdminTableProps {
  entries: AuditEntry[];
  total: number;
  page: number;
  totalPages: number;
  onRestore?: (entityType: string, entityId: string) => void;
  role?: string;
}

export function AuditAdminTable({
  entries,
  total,
  page,
  totalPages,
  onRestore,
  role,
}: AdminTableProps) {
  const t = useTranslations("AuditLog");
  const tTable = useTranslations("DataTable");
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [expanded, setExpanded] = useState<string | null>(null);

  const timeAgo = (date: Date) =>
    formatDistanceToNow(new Date(date), { addSuffix: true, locale: dateFnsLocale(locale) });

  const goToPage = (target: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(target));
    router.push(`?${params.toString()}`);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("total", { total })}</p>
      <div className="rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-4 py-2 text-start font-medium">{t("column.entity")}</th>
              <th className="px-4 py-2 text-start font-medium">{t("column.action")}</th>
              <th className="px-4 py-2 text-start font-medium">{t("column.user")}</th>
              <th className="px-4 py-2 text-start font-medium">{tTable("columns.date")}</th>
              {role === "admin" && (
                <th className="px-4 py-2 text-start font-medium">{t("column.actions")}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <React.Fragment key={entry.id}>
                <tr
                  className="border-b cursor-pointer hover:bg-muted/30"
                  onClick={() =>
                    setExpanded(expanded === entry.id ? null : entry.id)
                  }
                >
                  <td className="px-4 py-2">{auditLabel(t, "entity", entry.entityType)}</td>
                  <td className="px-4 py-2">
                    <Badge
                      variant={
                        entry.action === "deleted" ? "destructive" : "secondary"
                      }
                    >
                      {auditLabel(t, "action", entry.action)}
                    </Badge>
                  </td>
                  <td className="px-4 py-2">{entry.user?.name ?? t("system")}</td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {timeAgo(entry.createdAt)}
                  </td>
                  {role === "admin" && (
                    <td className="px-4 py-2">
                      {entry.action === "deleted" && entry.restored && (
                        <span className="text-xs text-muted-foreground">
                          {!entry.restored.at
                            ? t("restored")
                            : entry.restored.by
                              ? t("restoredAtBy", { time: timeAgo(entry.restored.at), user: entry.restored.by })
                              : t("restoredAt", { time: timeAgo(entry.restored.at) })}
                        </span>
                      )}
                      {entry.action === "deleted" && !entry.restored && onRestore && entry.entityType in RESTORABLE_MODELS && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestore(entry.entityType, entry.entityId);
                          }}
                        >
                          {t("restore")}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
                {expanded === entry.id && entry.changes != null ? (
                  <tr className="bg-muted/20">
                    <td colSpan={role === "admin" ? 5 : 4} className="px-4 py-2">
                      <pre className="text-xs [text-align:start] overflow-auto">
                        {JSON.stringify(entry.changes, null, 2)}
                      </pre>
                    </td>
                  </tr>
                ) : null}
              </React.Fragment>
            ))}
            {entries.length === 0 && (
              <tr>
                <td
                  colSpan={role === "admin" ? 5 : 4}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  {t("empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => goToPage(page - 1)}
        >
          {t("previous")}
        </Button>
        <span className="text-sm text-muted-foreground">
          {tTable("page", { page, total: totalPages })}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={page >= totalPages}
          onClick={() => goToPage(page + 1)}
        >
          {t("next")}
        </Button>
      </div>
    </div>
  );
}
