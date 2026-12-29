import { randomUUID } from "node:crypto";
import type { InvoiceRecord } from "@nextcrm/plugin-sdk";
import { formatXno, rawFor, UNIT } from "./nano";
import { SourceError } from "./node";
import { priceOf } from "./rate";
import { payTo, type Ctx } from "./settings";

/** An amount in XNO for what an invoice owed, at the price of that moment. Kept until no payment can match it any more. */
export interface Quote {
  id: string;
  invoiceId: string;
  number: string;
  /** What the invoice owed, in its currency. A payment of `raw` is recorded as this amount. */
  amount: string;
  currency: string;
  /** The price of one XNO in `currency` that was used. */
  price: string;
  raw: string;
  account: string;
  createdAt: number;
  expiresAt: number;
  /** The send block that paid it. */
  paidBy: string | null;
}

/** A payment that arrives this long after the quote ran out is still found, and admins are told about it. */
export const GRACE_MS = 7 * 24 * 3_600_000;
/** The node's and the server's clocks may differ. */
export const SKEW_MS = 5 * 60_000;

const quoteKey = (q: Quote) => `quote:${q.invoiceId}:${q.id}`;
export const saveQuote = (ctx: Ctx, q: Quote) => ctx.store.set(quoteKey(q), q);
export const forgetQuote = (ctx: Ctx, q: Quote) => ctx.store.delete(quoteKey(q));
/** The quotes of one invoice, or all of them. */
export async function storedQuotes(ctx: Ctx, invoiceId?: string): Promise<Quote[]> {
  return (await ctx.store.list(`quote:${invoiceId ? `${invoiceId}:` : ""}`)).map((e) => e.value as Quote);
}

/** Whether a customer should pay this quote now: it asks for what is owed, to the account that is set, and has not run out. */
export const isCurrent = (ctx: Ctx, q: Quote, invoice: InvoiceRecord | null, now = Date.now()) =>
  !q.paidBy && now < q.expiresAt && q.account === payTo(ctx) && invoice?.amountOwed === q.amount && invoice.currency === q.currency;

/** Whether a payment of the quote can still arrive and be noticed. */
export const isWatched = (q: Quote, now = Date.now()) => now < q.expiresAt + GRACE_MS;

/** A short UTC time for the panel and alerts. */
export const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const LOCK_MS = 60_000;

/** The button on the invoice. It never records a payment: only the check does. */
export async function createQuote(ctx: Ctx, invoiceId: string): Promise<string> {
  if (!ctx.settings.enabled) throw new Error(ctx.t("error.off"));
  const account = payTo(ctx);
  if (!account || !ctx.secrets.nodeUrl) throw new Error(ctx.t("panel.notSet"));
  const lock = `busy:${invoiceId}`;
  if (!(await ctx.store.claim(lock, LOCK_MS))) throw new Error(ctx.t("error.busy"));
  try {
    const invoice = await ctx.data.invoices.get(invoiceId);
    if (!invoice?.number || !invoice.amountOwed) throw new Error(ctx.t("error.nothingOwed"));
    if ((await storedQuotes(ctx, invoiceId)).some((q) => isCurrent(ctx, q, invoice))) return ctx.t("panel.exists");

    let price: string | null;
    try {
      price = await priceOf(ctx, invoice.currency);
    } catch (e) {
      if (!(e instanceof SourceError)) throw e;
      ctx.log.error(`No Nano price for invoice ${invoiceId}: ${e.message}`);
      throw new Error(ctx.t("error.priceLater"), { cause: e });
    }
    const base = price === null ? null : rawFor(invoice.amountOwed, price);
    if (price === null || base === null) throw new Error(ctx.t("error.currency", { currency: invoice.currency }));

    // Customers pay from ordinary wallets, which cannot attach a reference. The amount itself tells the payments apart:
    // no two quotes that are still watched ask for the same one.
    const taken = new Set((await storedQuotes(ctx)).filter((q) => isWatched(q)).map((q) => q.raw));
    let raw = base + UNIT;
    while (taken.has(raw.toString())) raw += UNIT;

    const now = Date.now();
    await saveQuote(ctx, {
      id: randomUUID(), invoiceId, number: invoice.number, amount: invoice.amountOwed, currency: invoice.currency, price,
      raw: raw.toString(), account, createdAt: now, expiresAt: now + ctx.settings.quoteMinutes * 60_000, paidBy: null,
    });
    return ctx.t("panel.created", { amount: formatXno(raw) });
  } finally {
    await ctx.store.delete(lock);
  }
}
