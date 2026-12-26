import { createTestContext } from "@nextcrm/plugin-sdk/testing";
import plugin from "../plugin";
import en from "../messages/en.json";
import type { Ctx } from "../settings";
import { FakeStripe, testKey } from "./fake-stripe";

const text = (key: string, params: Record<string, string | number> = {}) => {
  const message = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en) as string | undefined;
  if (message === undefined) return key; // as the host does
  return message.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
};

export const invoiceRow = (more: object = {}) => ({
  id: "inv-1", number: "2026-001", type: "INVOICE", status: "SENT", accountId: "acc-1", currency: "EUR",
  grandTotal: "1210.00", paidTotal: "0.00", balanceDue: "1210.00", dueDate: null, ...more,
});

/** The plugin with a key, switched on, a fake Stripe and one invoice of 1210 EUR. */
export function setup(rows: object[] = [invoiceRow()], { enabled = true, key = testKey() as string | null } = {}) {
  const stripe = new FakeStripe(key ?? "");
  const invoices = rows as Record<string, any>[];
  const ctx = createTestContext({ pluginId: plugin.id, settings: { enabled }, secrets: key ? { apiKey: key } : {}, data: { invoices }, fetch: stripe.fetch }) as ReturnType<typeof createTestContext> & Ctx;
  ctx.t = text;
  const logged: unknown[] = [];
  for (const level of ["debug", "info", "warn", "error"] as const) ctx.log[level] = (...args) => { logged.push([level, ...args]); };
  /** Another key: of the same Stripe account, or of another one */
  const useKey = (key: string, account = stripe) => {
    account["key"] = key;
    ctx.secrets.apiKey = key;
    ctx.http.fetch = account.fetch;
    return account;
  };
  const recordPayment = jest.spyOn(ctx.data.invoices, "recordPayment");
  const create = (invoiceId = "inv-1") => plugin.extensions.invoiceActions[0].handler(ctx, invoiceId, {});
  const check = () => plugin.extensions.crons[0].handler(ctx) as Promise<void>;
  return { stripe, ctx, key, invoice: invoices[0], logged, recordPayment, create, check, useKey, mails: ctx.notifications };
}
export { plugin };
