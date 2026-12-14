import type { EnrichmentField } from "@/lib/enrichment/types";

/** `labelKey` is the key in `Enrichment.field` where it is not the field name. It is only for the screen. */
export type PresetField = EnrichmentField & { labelKey?: string };

export const fieldLabelKey = (field: PresetField) => field.labelKey ?? field.name;

/** The label of a stored field name. A custom field has no label, so its stored name is shown with spaces. */
export function fieldLabel(t: (key: string) => string, presets: PresetField[], name: string): string {
  const preset = presets.find((field) => field.name === name);
  return preset ? t(`field.${fieldLabelKey(preset)}`) : name.replace(/_/g, " ");
}
