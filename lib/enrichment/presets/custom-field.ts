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
