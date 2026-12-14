// What all paid enrichment runs have in common: the limit per user and when a run counts as over.

export const RUNS_AT_ONCE = 5;
export const RUNS_PER_HOUR = 200;

/**
 * For the config of an Inngest job; each job counts on its own. Runs over the limit wait.
 *
 * Inngest lets `limit` runs start at once and frees the places evenly over the period, so any hour has at most
 * twice the limit.
 */
export const PAID_RUN_LIMIT = {
  throttle: { limit: RUNS_PER_HOUR / 2, period: "1h", key: "event.data.triggeredBy" },
  concurrency: { limit: RUNS_AT_ONCE, key: "event.data.triggeredBy" },
} as const;

/** Shown for any failed run; the real error can hold text from outside and stays in Inngest. */
export const SEARCH_FAILED = "The search did not finish. Start it again.";
export const USER_INACTIVE = "The user who started this is no longer active";

/** A contact person of a target who is on running since before this was left behind by a job that died, and may be started again. */
export const leftBehindBefore = () => new Date(Date.now() - 24 * 60 * 60 * 1000);
