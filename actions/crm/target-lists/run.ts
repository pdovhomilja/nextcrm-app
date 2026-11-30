// Shared auth and error handling for the target list actions. No "use server" here:
// this helper must not become an endpoint of its own.
import { revalidatePath } from "next/cache";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import type { AuthzUser } from "@/lib/authz";
import { CampaignLockedError } from "@/lib/campaigns/approval-lock";
import { TargetListError } from "@/lib/crm/target-lists/types";

// The messages the actions returned before the service; add and remove name the members.
const FAILED = {
  create: "Failed to create target list",
  update: "Failed to update target list",
  delete: "Failed to delete target list",
  restore: "Failed to restore target list",
  add: "Failed to add targets to list",
  remove: "Failed to remove target from list",
};

type Options = { verb: keyof typeof FAILED; alsoRevalidate?: string };

// `error?: undefined` keeps `res.error` readable on success, as callers use it.
type Result<T> = (T & { error?: undefined }) | { error: string };

export async function runTargetListAction<T>(
  { verb, alsoRevalidate }: Options,
  fn: (user: AuthzUser) => Promise<T>,
): Promise<Result<T>> {
  let user: AuthzUser;
  try { user = await requireAuthenticated(); } catch (e) { if (e instanceof AuthenticationError) return { error: "Unauthorized" }; throw e; }
  try {
    const result = await fn(user);
    revalidatePath("/[locale]/(routes)/campaigns/target-lists", "page");
    if (alsoRevalidate) revalidatePath(alsoRevalidate, "page");
    return result as T & { error?: undefined };
  } catch (error) {
    if (error instanceof TargetListError) return { error: "Forbidden" };
    if (error instanceof CampaignLockedError) return { error: error.message };
    console.log(`[${verb.toUpperCase()}_TARGET_LIST]`, error);
    return { error: FAILED[verb] };
  }
}
