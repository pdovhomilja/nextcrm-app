import { createTestContext } from "@nextcrm/plugin-sdk/testing";
import plugin from "../plugin";
import en from "../messages/en.json";
import type { Ctx } from "../settings";
import { FakeNode } from "./fake-node";

/** The genesis account: a real one, with a correct checksum. */
export const ACCOUNT = "nano_3t6k35gi95xu6tergt6p69ck76ogmitsa8mnijtpxm9fkcm736xtoncuohr3";
export const NODE_URL = "https://node.example.com/rpc";

const text = (key: string, params: Record<string, string | number> = {}) => {
  const message = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en) as string | undefined;
  if (message === undefined) return key; // as the host does
  return message.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
};

export const invoiceRow = (more: object = {}) => ({
  id: "inv-1", number: "2026-001", type: "INVOICE", status: "SENT", accountId: "acc-1", currency: "EUR",
  grandTotal: "1210.00", paidTotal: "0.00", balanceDue: "1210.00", dueDate: null, ...more,
});

/** The plugin switched on with an account and a node, a fake node and one invoice of 1210 EUR. */
export function setup(rows: object[] = [invoiceRow()], { enabled = true, account = ACCOUNT, nodeUrl = NODE_URL as string | null } = {}) {
  const node = new FakeNode();
  const invoices = rows as Record<string, any>[];
  const ctx = createTestContext({
    pluginId: plugin.id, settings: { enabled, account, quoteMinutes: 60 }, secrets: nodeUrl ? { nodeUrl } : {}, data: { invoices }, fetch: node.fetch,
  }) as ReturnType<typeof createTestContext> & Ctx;
  ctx.t = text;
  const logged: unknown[] = [];
  for (const level of ["debug", "info", "warn", "error"] as const) ctx.log[level] = (...args) => { logged.push([level, ...args]); };
  const recordPayment = jest.spyOn(ctx.data.invoices, "recordPayment");
  const create = (invoiceId = "inv-1") => plugin.extensions.invoiceActions[0].handler(ctx, invoiceId, {});
  const check = () => plugin.extensions.crons[0].handler(ctx) as Promise<void>;
  return { node, ctx, invoice: invoices[0], logged, recordPayment, create, check, mails: ctx.notifications };
}
export { plugin };
