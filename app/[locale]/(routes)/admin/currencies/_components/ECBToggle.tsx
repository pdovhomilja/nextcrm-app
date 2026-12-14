"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { setEcbAutoUpdate } from "../_actions/currencies";

export function ECBToggle({ initialEnabled }: { initialEnabled: boolean }) {
  const t = useTranslations("AdminPage.currencies.rates");
  const [enabled, setEnabled] = useState(initialEnabled);

  const handleToggle = async (checked: boolean) => {
    try {
      await setEcbAutoUpdate(checked);
      setEnabled(checked);
      toast.success(checked ? t("autoUpdateOn") : t("autoUpdateOff"));
    } catch {
      toast.error(t("autoUpdateFailed"));
    }
  };

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm text-muted-foreground">{t("autoUpdate")}</span>
      <Switch checked={enabled} onCheckedChange={handleToggle} />
    </div>
  );
}
