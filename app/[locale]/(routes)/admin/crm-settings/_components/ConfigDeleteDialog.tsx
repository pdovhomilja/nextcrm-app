"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deleteConfigValue, type CrmConfigType, type ConfigValue } from "../_actions/crm-settings";
import { toast } from "sonner";

interface Props {
  configType: CrmConfigType;
  item: ConfigValue;
  allValues: ConfigValue[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

export function ConfigDeleteDialog({ configType, item, allValues, open, onOpenChange }: Props) {
  const t = useTranslations("AdminPage.crmSettings");
  const tCommon = useTranslations("Common");
  const tTable = useTranslations("DataTable");
  const router = useRouter();
  const others = allValues.filter((v) => v.id !== item.id);
  const [replacementId, setReplacementId] = useState<string>("");
  const [loading, setLoading] = useState(false);

  async function handleDelete() {
    if (item.usageCount > 0 && !replacementId) {
      toast.error(t("replacementRequired"));
      return;
    }
    setLoading(true);
    try {
      const { error } = await deleteConfigValue(configType, item.id, item.usageCount > 0 ? replacementId : undefined);
      if (error) {
        toast.error(t(error));
        if (error === "replacementOtherTrigger") return;
        // The list on the page was out of date
        onOpenChange(false);
        router.refresh();
        return;
      }
      toast.success(t("deleted"));
      onOpenChange(false);
    } catch {
      toast.error(t("deleteFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("deleteTitle", { name: item.name })}</DialogTitle>
          {item.usageCount > 0 && (
            <DialogDescription>
              {t("deleteInUse", { count: item.usageCount })}
            </DialogDescription>
          )}
        </DialogHeader>
        {item.usageCount > 0 && (
          <div className="py-2">
            <Select onValueChange={setReplacementId}>
              <SelectTrigger><SelectValue placeholder={t("selectReplacement")} /></SelectTrigger>
              <SelectContent>
                {others.map((o) => (
                  <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tCommon("cancel")}</Button>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={loading || (item.usageCount > 0 && !replacementId)}
          >
            {loading ? t("deleting") : item.usageCount > 0 ? t("reassignAndDelete") : tTable("actions.delete")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
