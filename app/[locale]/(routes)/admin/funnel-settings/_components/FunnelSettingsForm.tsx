"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FunnelTimingSettings } from "@/lib/crm/funnel-timers";
import { mappedErrorText } from "@/lib/list-action-error";
import { updateFunnelSettings } from "../_actions/funnel-settings";

const FIELDS: Array<{ key: keyof FunnelTimingSettings; id: string; group: "kill" | "recycle" | "cadence" | "care" }> = [
  { key: "killAfterDays", id: "kill", group: "kill" },
  { key: "recycleAfterDays", id: "recycle", group: "recycle" },
  { key: "cadenceTouch1BusinessDays", id: "touch1", group: "cadence" },
  { key: "cadenceTouch2OffsetDays", id: "touch2", group: "cadence" },
  { key: "cadenceTouch3OffsetDays", id: "touch3", group: "cadence" },
  { key: "cadenceTouch4OffsetDays", id: "touch4", group: "cadence" },
  { key: "cadenceTouch5OffsetDays", id: "touch5", group: "cadence" },
  { key: "careCheckinDays", id: "checkin", group: "care" },
  { key: "careReferralDays", id: "referral", group: "care" },
  { key: "careQuarterIntervalDays", id: "quarterInterval", group: "care" },
  { key: "careQuarterCount", id: "quarterCount", group: "care" },
  { key: "renewalWindowDays", id: "renewal", group: "care" },
];

const FunnelSettingsForm = ({ initial }: { initial: FunnelTimingSettings }) => {
  const t = useTranslations("AdminPage.funnel");
  const tc = useTranslations("Common");
  const tErr = useTranslations("DataTable");
  const tInv = useTranslations("InvoicesAdminPage.settings");
  const [values, setValues] = useState<FunnelTimingSettings>(initial);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await updateFunnelSettings(values);
      if (res.error) toast.error(mappedErrorText(tErr, res.error, t("saveFailed")));
      else toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const groups = Array.from(new Set(FIELDS.map((f) => f.group)));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t("description")}
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {groups.map((group) => (
          <div key={group} className="space-y-2">
            <h3 className="text-sm font-semibold">{t(`groups.${group}`)}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              {FIELDS.filter((f) => f.group === group).map((f) => (
                <label key={f.key} className="space-y-1 text-sm">
                  <span>{t(`fields.${f.id}`)}</span>
                  <Input
                    type="number"
                    min={0}
                    value={values[f.key]}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
        <Button onClick={save} disabled={saving}>
          {saving ? tc("savingData") : tInv("save")}
        </Button>
      </CardContent>
    </Card>
  );
};

export default FunnelSettingsForm;
