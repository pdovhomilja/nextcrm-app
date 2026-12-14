"use client";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { AuditEntry } from "./Entry";
import { getAuditLogByEntity } from "@/actions/crm/audit-log/get-audit-log-by-entity";
import { Button } from "@/components/ui/button";

type AuditLogEntry = Awaited<ReturnType<typeof getAuditLogByEntity>>["data"][number];

interface TimelineProps {
  entityType: string;
  entityId: string;
  initialData: Awaited<ReturnType<typeof getAuditLogByEntity>>;
  role?: string;
  onRestore?: (entryId: string) => void;
}

export function AuditTimeline({ entityType, entityId, initialData, role, onRestore }: TimelineProps) {
  const t = useTranslations("AuditLog");
  const [entries, setEntries] = useState<AuditLogEntry[]>(initialData.data);
  const [cursor, setCursor] = useState<string | null>(initialData.nextCursor);
  const [isPending, startTransition] = useTransition();

  const loadMore = () => {
    startTransition(async () => {
      const result = await getAuditLogByEntity(entityType, entityId, cursor ?? undefined);
      setEntries((prev) => [...prev, ...result.data]);
      setCursor(result.nextCursor);
    });
  };

  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground py-4">{t("noHistory")}</p>;
  }

  return (
    <div>
      <div className="divide-y">
        {entries.map((entry) => (
          <AuditEntry
            key={entry.id}
            entry={entry as any}
            showRestore={role === "admin"}
            onRestore={onRestore ? () => onRestore(entry.id) : undefined}
          />
        ))}
      </div>
      {cursor && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 w-full"
          onClick={loadMore}
          disabled={isPending}
        >
          {isPending ? t("loading") : t("loadMore")}
        </Button>
      )}
    </div>
  );
}
