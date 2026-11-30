// Shared auth and error handling for the contract actions. No "use server" here:
// this helper must not become an endpoint of its own. The messages are the ones
// the contract forms already show.
import { revalidatePath } from "next/cache";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import type { AuthzUser } from "@/lib/authz";
import { ContractError } from "@/lib/crm/contracts/types";

type Verb = "create" | "update" | "delete" | "restore";
type Options = { verb: Verb; revalidate?: string[] };

const UNAUTHORIZED: Record<Verb, string> = {
  create: "User not logged in.",
  update: "User not logged in.",
  delete: "User not logged in.",
  restore: "Unauthorized",
};

const FAILED: Record<Verb, string> = {
  create: "Something went wrong while trying to run CreateNewContract action. Please try again.",
  update: "Something went wrong while trying to run UpdateContract action. Please try again.",
  delete: "Something went wrong while trying to run DeleteContract action. Please try again.",
  restore: "Failed to restore contract",
};

// `error?: undefined` keeps `res.error` readable on success, as callers use it.
type Result<T> = (T & { error?: undefined }) | { error: string };

export async function runContractAction<T>(
  { verb, revalidate = [] }: Options,
  fn: (user: AuthzUser) => Promise<T>,
): Promise<Result<T>> {
  let user: AuthzUser;
  try { user = await requireAuthenticated(); } catch (e) { if (e instanceof AuthenticationError) return { error: UNAUTHORIZED[verb] }; throw e; }
  try {
    const result = await fn(user);
    for (const path of revalidate) revalidatePath(path, "page");
    return result as T & { error?: undefined };
  } catch (error) {
    if (error instanceof ContractError) return { error: "Forbidden" };
    console.log(`[${verb.toUpperCase()}_CONTRACT]`, error);
    return { error: FAILED[verb] };
  }
}
