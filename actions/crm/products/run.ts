// Shared auth and error handling for the product actions. No "use server" here:
// this helper must not become an endpoint of its own. The messages are the ones
// the product forms already show.
import { revalidatePath } from "next/cache";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import type { AuthzUser } from "@/lib/authz";
import { ProductError } from "@/lib/crm/products/types";

const FAILED = {
  create: "Failed to create product",
  update: "Failed to update product",
  delete: "Failed to delete product",
  restore: "Failed to restore product",
};

type Options = { verb: keyof typeof FAILED; alsoRevalidate?: string };

// `error?: undefined` keeps `res.error` readable on success, as callers use it.
type Result<T> = (T & { error?: undefined }) | { error: string };

export async function runProductAction<T>(
  { verb, alsoRevalidate }: Options,
  fn: (user: AuthzUser) => Promise<T>,
): Promise<Result<T>> {
  let user: AuthzUser;
  try { user = await requireAuthenticated(); } catch (e) { if (e instanceof AuthenticationError) return { error: "Unauthorized" }; throw e; }
  try {
    const result = await fn(user);
    revalidatePath("/[locale]/(routes)/crm/products", "page");
    if (alsoRevalidate) revalidatePath(alsoRevalidate, "page");
    return result as T & { error?: undefined };
  } catch (error) {
    if (error instanceof ProductError) return { error: error.code === "forbidden" ? "Forbidden" : error.message };
    console.log(`[${verb.toUpperCase()}_PRODUCT]`, error);
    return { error: FAILED[verb] };
  }
}
