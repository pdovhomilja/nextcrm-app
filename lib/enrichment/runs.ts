// What all paid enrichment runs have in common: the limit per user and when a run counts as over.

export const RUNS_AT_ONCE = 5;

/** For the config of an Inngest job; each job counts on its own. Runs over the limit wait. */
const perUser = (limit: number) =>
  ({
    throttle: { limit, period: "1h", key: "event.data.triggeredBy" },
    concurrency: { limit: RUNS_AT_ONCE, key: "event.data.triggeredBy" },
  }) as const;

// A user gets at most 200 searches of each kind in an hour. Inngest lets `limit` runs start at once and frees the
// places evenly over the hour, so a job reaches twice its limit: 2 × 100 agent runs for targets, and for contacts
// 2 × 75 in the job + 50 live on the contact page.
export const AGENT_RUN_LIMIT = perUser(100);
export const CONTACT_RUN_LIMIT = perUser(75);
export const LIVE_SEARCHES_PER_HOUR = 50;

/**
 * The fixed reasons the jobs store with a skipped or failed run, in English (the API and MCP return them as stored).
 * Pages show Enrichment.reasons.<key> instead. `searchFailed` is shown for any failed run; the real error can hold
 * text from outside and stays in Inngest.
 */
export const REASONS = {
  searchFailed: "The search did not finish. Start it again.",
  userInactive: "The user who started this is no longer active",
  noAnthropicKey: "NO_API_KEY: configure ANTHROPIC key in admin or profile settings",
  noContactKeys: "NO_API_KEY: configure keys in admin or profile settings",
  targetArchived: "Target was archived",
  contactArchived: "Contact was archived",
  targetNoEmailOrCompany: "No email or company on target",
  contactNoEmail: "No email on contact",
  nothingToFill: "Nothing to fill: the chosen fields already have a value or cannot be filled",
  alreadyRunning: "The same search is already running",
  enrichedRecently: "Enriched within last 7 days",
  cancelled: "Cancelled by user",
} as const;

/** A run that is still searching. All attempts of a run fit in an hour; an older row was left behind by a job that died. */
export const stillRunning = () => ({ status: "RUNNING" as const, updatedAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } });

/** A contact person of a target who is on running since before this was left behind by a job that died, and may be started again. */
export const leftBehindBefore = () => new Date(Date.now() - 24 * 60 * 60 * 1000);

/** In `result` of a live search on the contact page from its start, to tell it from a queued one. */
export const LIVE = { live: true };

/**
 * A live search ends within two minutes. One that is still running after ten was cut off by a restart of the app,
 * and nothing will end it. (A queued one is tried again by Inngest.)
 */
export function endedEnrichment<T extends { status: string; error: string | null; result: unknown; createdAt: Date }>(row: T): T {
  const cutOff = row.status === "RUNNING" && (row.result as { live?: boolean } | null)?.live && Date.now() - row.createdAt.getTime() > 10 * 60 * 1000;
  return cutOff ? { ...row, status: "FAILED", error: REASONS.searchFailed } : row;
}
