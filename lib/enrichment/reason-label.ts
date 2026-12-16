import { REASONS } from "@/lib/enrichment/runs";

type Translator = (key: string) => string;

/** The reason of a run in the language of the page (Enrichment.reasons); any other text as it was stored. */
export function enrichmentReason(t: Translator, error: string): string {
  const key = Object.entries(REASONS).find(([, text]) => text === error)?.[0];
  return key ? t(`reasons.${key}`) : error;
}
