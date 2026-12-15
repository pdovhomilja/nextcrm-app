import { SEARCH_FAILED, USER_INACTIVE } from "@/lib/enrichment/runs";

// The fixed reasons the enrichment jobs store with a run, in English, and their label in Enrichment.reasons.
// The stored text stays as it is (the API and MCP return it); only pages translate it.
export const ENRICHMENT_REASONS: Record<string, string> = {
  [SEARCH_FAILED]: "searchFailed",
  [USER_INACTIVE]: "userInactive",
  "NO_API_KEY: configure ANTHROPIC key in admin or profile settings": "noApiKey",
  "NO_API_KEY: configure keys in admin or profile settings": "noApiKey",
  "Target was archived": "targetArchived",
  "Contact was archived": "contactArchived",
  "No email or company on target": "targetNoEmailOrCompany",
  "No email on contact": "contactNoEmail",
  "Nothing to fill: the chosen fields already have a value or cannot be filled": "nothingToFill",
  "The same search is already running": "alreadyRunning",
  "Enriched within last 7 days": "enrichedRecently",
  "Cancelled by user": "cancelled",
  "already enriched": "alreadyEnriched",
};

type Translator = (key: string) => string;

/** The reason of a run in the language of the page; any other text as it was stored. */
export function enrichmentReason(t: Translator, error: string): string {
  const key = Object.hasOwn(ENRICHMENT_REASONS, error) ? ENRICHMENT_REASONS[error] : undefined;
  return key ? t(`reasons.${key}`) : error;
}
