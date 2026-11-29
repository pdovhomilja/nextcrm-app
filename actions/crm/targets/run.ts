// Shared auth and error handling for the target actions. No "use server" here:
// this helper must not become an endpoint of its own.
import { revalidatePath } from "next/cache";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import type { AuthzUser } from "@/lib/authz";
import { CampaignLockedError } from "@/lib/campaigns/approval-lock";
import { TargetError } from "@/lib/crm/targets/types";

type Options = { verb: "create" | "update" | "delete" | "restore"; alsoRevalidate?: string };

// `error?: undefined` keeps `res.error` readable on success, as callers use it.
type Result<T> = (T & { error?: undefined }) | { error: string };

export async function runTargetAction<T>(
  { verb, alsoRevalidate }: Options,
  fn: (user: AuthzUser) => Promise<T>,
): Promise<Result<T>> {
  let user: AuthzUser;
  try { user = await requireAuthenticated(); } catch (e) { if (e instanceof AuthenticationError) return { error: "Unauthorized" }; throw e; }
  try {
    const result = await fn(user);
    revalidatePath("/[locale]/(routes)/campaigns/targets", "page");
    if (alsoRevalidate) revalidatePath(alsoRevalidate, "page");
    return result as T & { error?: undefined };
  } catch (error) {
    if (error instanceof TargetError) return { error: "Forbidden" };
    if (error instanceof CampaignLockedError) return { error: error.message };
    console.log(`[${verb.toUpperCase()}_TARGET]`, error);
    return { error: `Failed to ${verb} target` };
  }
}
