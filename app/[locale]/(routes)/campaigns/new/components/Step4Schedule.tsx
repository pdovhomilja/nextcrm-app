"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type FollowUpStep = {
  order: number;
  template_id: string;
  subject: string;
  delay_days: number;
  send_to: "all" | "non_openers";
};

type Template = { id: string; name: string };

type Props = {
  initialData: {
    send_now?: boolean;
    scheduled_at?: Date;
    followUpSteps?: FollowUpStep[];
  };
  templates: Template[];
  onSubmit: (data: {
    send_now: boolean;
    scheduled_at?: Date;
    followUpSteps: FollowUpStep[];
  }) => Promise<void>;
  onBack: () => void;
  isSubmitting: boolean;
};

export function Step4Schedule({
  initialData,
  templates,
  onSubmit,
  onBack,
  isSubmitting,
}: Props) {
  const t = useTranslations("CampaignsPage");
  const [sendNow, setSendNow] = useState(initialData.send_now ?? false);
  const [scheduledAt, setScheduledAt] = useState<string>(() => {
    if (initialData.scheduled_at) {
      return new Date(initialData.scheduled_at).toISOString().slice(0, 16);
    }
    return "";
  });
  const [followUps, setFollowUps] = useState<FollowUpStep[]>(
    initialData.followUpSteps ?? []
  );
  const [error, setError] = useState("");

  const addFollowUp = () => {
    setFollowUps((prev) => [
      ...prev,
      {
        order: prev.length + 1,
        template_id: templates[0]?.id ?? "",
        subject: "",
        delay_days: 3,
        send_to: "all",
      },
    ]);
  };

  const removeFollowUp = (i: number) =>
    setFollowUps((prev) =>
      prev
        .filter((_, idx) => idx !== i)
        .map((s, idx) => ({ ...s, order: idx + 1 }))
    );

  const updateFollowUp = (i: number, patch: Partial<FollowUpStep>) => {
    setFollowUps((prev) =>
      prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s))
    );
  };

  const handleSubmit = async () => {
    if (!sendNow && !scheduledAt) {
      setError(t("wizard.schedule.pickDate"));
      return;
    }
    await onSubmit({
      send_now: sendNow,
      scheduled_at: sendNow ? undefined : new Date(scheduledAt),
      followUpSteps: followUps,
    });
  };

  return (
    <div className="flex flex-col gap-6 max-w-lg">
      {/* Send timing */}
      <div className="flex flex-col gap-3">
        <Label>{t("wizard.schedule.when")}</Label>
        <div className="flex gap-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              checked={sendNow}
              onChange={() => {
                setSendNow(true);
                setError("");
              }}
            />
            <span className="text-sm">{t("wizard.schedule.sendNow")}</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              checked={!sendNow}
              onChange={() => {
                setSendNow(false);
                setError("");
              }}
            />
            <span className="text-sm">{t("wizard.schedule.later")}</span>
          </label>
        </div>
        {!sendNow && (
          <Input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
          />
        )}
      </div>

      {/* Follow-ups */}
      <div className="flex flex-col gap-3">
        <Label>{t("wizard.schedule.followUps")}</Label>
        {followUps.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("wizard.schedule.noFollowUps")}
          </p>
        )}
        {followUps.map((fu, i) => (
          <div key={i} className="border rounded-md p-3 flex flex-col gap-2">
            <div className="flex justify-between items-center">
              <span className="text-sm font-medium">{t("detail.steps.followUp", { n: i + 1 })}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => removeFollowUp(i)}
              >
                {t("wizard.schedule.remove")}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">{t("wizard.schedule.delay")}</Label>
                <Input
                  type="number"
                  min={1}
                  value={fu.delay_days}
                  onChange={(e) =>
                    updateFollowUp(i, {
                      delay_days: parseInt(e.target.value) || 1,
                    })
                  }
                />
              </div>
              <div>
                <Label className="text-xs">{t("wizard.schedule.sendTo")}</Label>
                <select
                  className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={fu.send_to}
                  onChange={(e) =>
                    updateFollowUp(i, {
                      send_to: e.target.value as "all" | "non_openers",
                    })
                  }
                >
                  <option value="all">{t("detail.steps.allRecipients")}</option>
                  <option value="non_openers">{t("detail.steps.nonOpeners")}</option>
                </select>
              </div>
            </div>
            <div>
              <Label className="text-xs">{t("template")}</Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={fu.template_id}
                onChange={(e) =>
                  updateFollowUp(i, { template_id: e.target.value })
                }
              >
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">{t("wizard.schedule.subject")}</Label>
              <Input
                value={fu.subject}
                onChange={(e) => updateFollowUp(i, { subject: e.target.value })}
                placeholder={t("wizard.schedule.followUpSubjectPlaceholder")}
              />
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" onClick={addFollowUp}>
          {t("wizard.schedule.addFollowUp")}
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex justify-between">
        <Button variant="outline" onClick={onBack} className="gap-1">
          <span className="rtl:rotate-180">←</span> {t("targets.importDialog.back")}
        </Button>
        <Button onClick={handleSubmit} disabled={isSubmitting}>
          {isSubmitting ? t("wizard.schedule.submitting") : t("wizard.schedule.submit")}
        </Button>
      </div>
    </div>
  );
}
