"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, X } from "lucide-react";
import type { EnrichmentField } from "@/lib/enrichment/types";
import { useTranslations } from "next-intl";
import { CONTACT_PRESET_FIELDS } from "@/lib/enrichment/presets/contact-fields";
import { CONTACTS_OPTION } from "@/lib/enrichment/presets/target-fields";
import { customField } from "@/lib/enrichment/presets/custom-field";
import { fieldLabelKey, type PresetField } from "@/lib/enrichment/presets/field-label";

interface EnrichFieldSelectorProps {
  onStart: (fields: EnrichmentField[]) => void;
  loading?: boolean;
  presetFields?: PresetField[];
  defaultSelected?: string[];
  /** The target job: it can add people found at the company, and knows no custom fields. */
  forTargets?: boolean;
}

export function EnrichFieldSelector({
  onStart,
  loading,
  presetFields = CONTACT_PRESET_FIELDS,
  defaultSelected = ["position", "social_linkedin", "website", "description"],
  forTargets,
}: EnrichFieldSelectorProps) {
  const t = useTranslations("Enrichment");
  const [selected, setSelected] = useState<Set<string>>(new Set(defaultSelected));
  const [customFields, setCustomFields] = useState<EnrichmentField[]>([]);
  const [customName, setCustomName] = useState("");
  const [customDesc, setCustomDesc] = useState("");

  const toggle = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });
  };

  const addCustom = () => {
    if (!customName.trim()) return;
    const field = customField(
      customName.trim(),
      customDesc.trim() || `Find the ${customName.trim()} for this contact`
    );
    setCustomFields((prev) => [...prev, field]);
    setSelected((prev) => { const next = new Set(prev); next.add(field.name); return next; });
    setCustomName("");
    setCustomDesc("");
  };

  const removeCustom = (name: string) => {
    setCustomFields((prev) => prev.filter((f) => f.name !== name));
    setSelected((prev) => { const next = new Set(prev); next.delete(name); return next; });
  };

  const allFields: PresetField[] = [...presetFields, ...customFields, ...(forTargets ? [CONTACTS_OPTION] : [])];
  // The label key stays on the screen; the request carries only what the agent reads.
  const selectedFields = allFields.filter((f) => selected.has(f.name)).map(({ labelKey, ...field }) => field);

  return (
    <div className="space-y-4">
      {!forTargets && (
        <p className="text-sm text-muted-foreground">
          {t("fields.intro")}
        </p>
      )}

      <div className="space-y-2">
        {presetFields.map((field) => (
          <div key={field.name} className="flex items-center gap-2">
            <Checkbox
              id={field.name}
              checked={selected.has(field.name)}
              onCheckedChange={() => toggle(field.name)}
            />
            <Label htmlFor={field.name} className="cursor-pointer font-normal">
              {t(`field.${fieldLabelKey(field)}`)}
            </Label>
          </div>
        ))}

        {customFields.map((field) => (
          <div key={field.name} className="flex items-center gap-2">
            <Checkbox
              id={field.name}
              checked={selected.has(field.name)}
              onCheckedChange={() => toggle(field.name)}
            />
            <Label htmlFor={field.name} className="cursor-pointer font-normal flex-1">
              {field.displayName}
            </Label>
            <Button variant="ghost" size="sm" onClick={() => removeCustom(field.name)}>
              <X className="h-3 w-3" />
            </Button>
          </div>
        ))}
      </div>

      {forTargets ? (
        <div className="flex items-start gap-2 border rounded-md p-3">
          <Checkbox
            id={CONTACTS_OPTION.name}
            aria-describedby="contacts-hint"
            checked={selected.has(CONTACTS_OPTION.name)}
            onCheckedChange={() => toggle(CONTACTS_OPTION.name)}
          />
          <div className="grid gap-1.5 leading-none">
            <Label htmlFor={CONTACTS_OPTION.name} className="cursor-pointer font-normal">
              {t("fields.addContacts")}
            </Label>
            <p id="contacts-hint" className="text-xs text-muted-foreground">{t("fields.addContactsHint")}</p>
          </div>
        </div>
      ) : (
        <div className="border rounded-md p-3 space-y-2 bg-muted/30">
          <p className="text-xs font-medium text-muted-foreground">{t("fields.customTitle")}</p>
          <Input
            placeholder={t("fields.customName")}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            className="h-8 text-sm"
          />
          <Input
            placeholder={t("fields.customDescription")}
            value={customDesc}
            onChange={(e) => setCustomDesc(e.target.value)}
            className="h-8 text-sm"
          />
          <Button variant="outline" size="sm" onClick={addCustom} disabled={!customName.trim()}>
            <Plus className="h-3 w-3 me-1" /> {t("fields.add")}
          </Button>
        </div>
      )}

      <Button
        className="w-full"
        disabled={selectedFields.length === 0 || loading}
        onClick={() => onStart(selectedFields)}
      >
        {loading ? t("starting") : t("fields.start", { count: selectedFields.filter((f) => f.name !== CONTACTS_OPTION.name).length })}
      </Button>
    </div>
  );
}
