"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

type Props = {
  initialData: {
    name?: string;
    description?: string;
    from_name?: string;
    reply_to?: string;
  };
  onNext: (data: {
    name: string;
    description?: string;
    from_name?: string;
    reply_to?: string;
  }) => void;
};

export function Step1Details({ initialData, onNext }: Props) {
  const t = useTranslations("CampaignsPage");
  const tCommon = useTranslations("Common");
  const [name, setName] = useState(initialData.name ?? "");
  const [description, setDescription] = useState(
    initialData.description ?? ""
  );
  const [fromName, setFromName] = useState(initialData.from_name ?? "");
  const [replyTo, setReplyTo] = useState(initialData.reply_to ?? "");
  const [error, setError] = useState("");

  const handleNext = () => {
    if (!name.trim()) {
      setError(t("wizard.details.nameRequired"));
      return;
    }
    onNext({
      name: name.trim(),
      description: description || undefined,
      from_name: fromName || undefined,
      reply_to: replyTo || undefined,
    });
  };

  return (
    <div className="flex flex-col gap-4 max-w-lg">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="name">{t("wizard.details.name")}</Label>
        <Input
          id="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          placeholder={t("wizard.details.namePlaceholder")}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="description">{tCommon("description")}</Label>
        <Textarea
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("wizard.details.descriptionPlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fromName">{t("wizard.details.fromName")}</Label>
        <Input
          id="fromName"
          value={fromName}
          onChange={(e) => setFromName(e.target.value)}
          placeholder={t("wizard.details.fromNamePlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="replyTo">{t("wizard.details.replyTo")}</Label>
        <Input
          id="replyTo"
          value={replyTo}
          onChange={(e) => setReplyTo(e.target.value)}
          placeholder={t("wizard.details.replyToPlaceholder")}
        />
      </div>
      <div className="flex justify-end">
        <Button onClick={handleNext} className="gap-1">
          {t("targets.importDialog.next")} <span className="rtl:rotate-180">→</span>
        </Button>
      </div>
    </div>
  );
}
