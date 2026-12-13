import type { EnrichmentField } from "@/lib/enrichment/types";

/** A text field that is not in the presets. The description is the instruction for the enrichment agent. */
export function customField(displayName: string, description: string): EnrichmentField {
  return {
    name: displayName.toLowerCase().replace(/\s+/g, "_"),
    displayName,
    description,
    type: "string",
    required: false,
  };
}

/** The key in `Enrichment.field`. The contact preset calls its description "Company Description". */
export const fieldLabelKey = (field: EnrichmentField) =>
  field.displayName === "Company Description" ? "company_description" : field.name;
