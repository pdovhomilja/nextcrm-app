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
import type { AuditAction, AuditEntityType } from "@/lib/audit-log";

// Records, so that the compiler asks for a new type or action here
const ENTITY_TYPES = Object.keys({
  account: true, contact: true, lead: true, opportunity: true, contract: true, target: true, target_list: true, product: true,
  account_product: true, opportunity_line_item: true, contract_line_item: true, order: true, price_list: true,
  price_list_rule: true, product_category: true, user: true, plugin: true,
} satisfies Record<AuditEntityType, true>);
const ACTIONS = Object.keys({
  created: true, updated: true, deleted: true, restored: true, relation_added: true, relation_removed: true, imported: true,
  cancelled: true, installed: true, uninstalled: true, enabled: true, disabled: true, settings_changed: true, upgraded: true,
} satisfies Record<AuditAction, true>);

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
          aria-label={t("from")}
        />
        <span className="text-muted-foreground text-sm">{t("dateSeparator")}</span>
        <Input
          type="date"
          className="w-36"
          value={dateTo ?? ""}
          onChange={(e) => apply({ dateTo: e.target.value })}
          aria-label={t("to")}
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
