"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Pencil, Trash2 } from "lucide-react";
import { ConfigEditDialog } from "./ConfigEditDialog";
import { ConfigDeleteDialog } from "./ConfigDeleteDialog";
import { ConfigAddDialog } from "./ConfigAddDialog";
import type { CrmConfigType, ConfigValue } from "../_actions/crm-settings";

interface Props {
  configType: CrmConfigType;
  values: ConfigValue[];
}

export function ConfigList({ configType, values }: Props) {
  const t = useTranslations("AdminPage.crmSettings");
  const locale = useLocale();
  const [editItem, setEditItem] = useState<ConfigValue | null>(null);
  const [deleteItem, setDeleteItem] = useState<ConfigValue | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm text-muted-foreground">{t("count", { count: values.length })}</p>
        <ConfigAddDialog configType={configType} />
      </div>
      <div className="divide-y rounded-md border">
        {values.length === 0 && (
          <p className="px-4 py-3 text-sm text-muted-foreground">{t("empty")}</p>
        )}
        {values.map((item) => (
          <div key={item.id} className="flex items-center justify-between px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm font-medium">{item.name}</span>
              {item.usageCount > 0 && (
                <Badge variant="secondary">{t("inUse", { count: item.usageCount })}</Badge>
              )}
              {item.stageKind && (
                <Badge variant="outline">{t(`stageKinds.${item.stageKind}`)}</Badge>
              )}
              {configType === "salesStage" && (
                <span className="text-sm text-muted-foreground">
                  {item.probability == null
                    ? t("noProbability")
                    : t("probabilityValue", { value: (item.probability / 100).toLocaleString(locale, { style: "percent" }) })}
                </span>
              )}
            </div>
            <div className="flex gap-1">
              <Button size="icon" variant="ghost" onClick={() => setEditItem(item)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={values.length <= 1}
                title={values.length <= 1 ? t("lastValue") : undefined}
                onClick={() => setDeleteItem(item)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
      </div>
      {editItem && (
        <ConfigEditDialog
          configType={configType}
          id={editItem.id}
          currentName={editItem.name}
          currentStageKind={editItem.stageKind ?? null}
          currentProbability={editItem.probability ?? null}
          open={!!editItem}
          onOpenChange={(v) => { if (!v) setEditItem(null); }}
        />
      )}
      {deleteItem && (
        <ConfigDeleteDialog
          configType={configType}
          item={deleteItem}
          allValues={values}
          open={!!deleteItem}
          onOpenChange={(v) => { if (!v) setDeleteItem(null); }}
        />
      )}
    </div>
  );
}
