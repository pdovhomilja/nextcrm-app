import { createInvoice as create } from "@/actions/invoices/create-invoice";

/** The invoice an action saved. A refusal, which the action returns as a code, fails the test. */
export function saved<T extends object>(result: T): Exclude<T, { error: string }> {
  if ("error" in result) throw new Error(String(result.error));
  return result as Exclude<T, { error: string }>;
}

export const createInvoice = async (raw: unknown) => saved(await create(raw));
