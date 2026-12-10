import { getApiKey } from "@/lib/api-keys";
import { missingSandboxKey } from "@/lib/enrichment/sandbox/run-agent";

/**
 * Keys the queued target-enrichment job (inngest/functions/enrich-target.ts)
 * needs: Anthropic through the key tiers, and the selected sandbox backend's
 * key from the environment only (E2B_API_KEY, or FLOO_KEY when
 * ENRICHMENT_SANDBOX_PROVIDER=floo).
 * Returns the first missing one, or null when the job can run.
 */
export async function missingTargetEnrichmentKey(
  userId: string
): Promise<"ANTHROPIC" | "E2B_API_KEY" | "FLOO_KEY" | null> {
  if (!(await getApiKey("ANTHROPIC", userId))) return "ANTHROPIC";
  return missingSandboxKey();
}
