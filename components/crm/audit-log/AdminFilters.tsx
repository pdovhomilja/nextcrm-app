"use client";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ENTITY_TYPES = ["account", "contact", "lead", "opportunity", "contract", "target", "target_list", "product"] as const;
const ACTIONS = ["created", "updated", "deleted", "restored", "relation_added", "relation_removed"] as const;

interface AdminFiltersProps {
  entityType?: string;
  action?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function AdminFilters({
  entityType,
  action,
  dateFrom,
  dateTo,
}: AdminFiltersProps) {
  const t = useTranslations("AuditLog");
  const tTable = useTranslations("DataTable");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const apply = (overrides: Record<string, string>) => {
    // Start from current URL params so we don't drop unknown params
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", "1"); // reset page on filter change
    Object.entries(overrides).forEach(([k, v]) => {
      if (v) params.set(k, v);
      else params.delete(k);
    });
    router.push(`${pathname}?${params.toString()}`);
  };

  const clear = () => router.push(pathname);

  return (
    <div className="flex flex-wrap gap-3 items-end">
      <Select
        value={entityType ?? "all"}
        onValueChange={(v) => apply({ entityType: v === "all" ? "" : v })}
      >
        <SelectTrigger className="w-auto gap-2 sm:min-w-40">
          <SelectValue placeholder={t("column.entity")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("allEntities")}</SelectItem>
          {ENTITY_TYPES.map((value) => (
            <SelectItem key={value} value={value}>{t(`entity.${value}`)}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={action ?? "all"}
        onValueChange={(v) => apply({ action: v === "all" ? "" : v })}
      >
        <SelectTrigger className="w-auto gap-2 sm:min-w-40">
          <SelectValue placeholder={t("column.action")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("allActions")}</SelectItem>
          {ACTIONS.map((value) => (
            <SelectItem key={value} value={value}>{t(`action.${value}`)}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="flex items-center gap-2">
        <Input
          type="date"
          className="w-36"
          value={dateFrom ?? ""}
          onChange={(e) => apply({ dateFrom: e.target.value })}
          placeholder={t("from")}
        />
        <span className="text-muted-foreground text-sm">{t("dateSeparator")}</span>
        <Input
          type="date"
          className="w-36"
          value={dateTo ?? ""}
          onChange={(e) => apply({ dateTo: e.target.value })}
          placeholder={t("to")}
        />
      </div>

      {(entityType || action || dateFrom || dateTo) && (
        <Button variant="ghost" size="sm" onClick={clear}>
          {tTable("clearFilters")}
        </Button>
      )}
    </div>
  );
}
