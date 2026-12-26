import { randomUUID } from "node:crypto";
import type { InvoiceRecord } from "@nextcrm/plugin-sdk";
import { toMinor } from "./amounts";
import { keyId, mode, type Ctx } from "./settings";
import { sessionsOf, stripeClient, StripeError, type Stripe } from "./stripe";

/** A payment link this plugin created. It is kept until no customer can pay with it any more. */
export interface Link {
  id: string;
  url: string;
  invoiceId: string;
  number: string;
  amount: string;
  currency: string;
  mode: "live" | "test";
  /** False once it was switched off in Stripe. */
  active: boolean;
  /** The key that was last used to look for the link in Stripe, and whether it is out of its reach. */
  keyId: string;
  unreachable: boolean;
}

const linkKey = (link: Link) => `link:${link.invoiceId}:${link.id}`;
export const saveLink = (ctx: Ctx, link: Link) => ctx.store.set(linkKey(link), link);
export const forgetLink = (ctx: Ctx, link: Link) => ctx.store.delete(linkKey(link));
/** The links of one invoice, or all of them. */
export async function storedLinks(ctx: Ctx, invoiceId?: string): Promise<Link[]> {
  return (await ctx.store.list(`link:${invoiceId ? `${invoiceId}:` : ""}`)).map((e) => e.value as Link);
}
/** For alerts. An invoice can have more than one link. */
export const linkName = (link: Link) => `${link.number} (${link.mode})`;
export const joinNames = (names: string[]) => Array.from(new Set(names)).sort().join(", ");

/** Set once a payment was dealt with, with its invoice, so that a refund or dispute can be matched to it. */
export const paymentKey = (paymentIntent: string | null) => `payment:${paymentIntent}`;

/** Whether a customer may still pay with the link: it asks for exactly what is owed. */
export const isCurrent = (link: Link, invoice: InvoiceRecord | null) =>
  link.active && invoice?.amountOwed === link.amount && invoice.currency === link.currency;

/** Whether the present key was seen to reach the link. After a change of key that is not known until Stripe was asked. */
export const isWatched = (ctx: Ctx, link: Link) => link.keyId === keyId(ctx) && !link.unreachable;

/** Asks Stripe whether the present key reaches the link. When it does not, nobody notices a payment: admins are told once. */
export async function findLink(ctx: Ctx, stripe: Stripe, link: Link): Promise<Link> {
  if (link.unreachable && link.keyId === keyId(ctx)) return link;
  const unreachable = link.mode !== mode(ctx) || !(await stripe.hasLink(link.id));
  if (!unreachable && isWatched(ctx, link)) return link;
  if (unreachable && !link.unreachable) await ctx.store.set(`lost:${link.id}`, linkName(link));
  const found = { ...link, keyId: keyId(ctx), unreachable };
  await saveLink(ctx, found);
  return found;
}

export async function switchOff(ctx: Ctx, stripe: Stripe, link: Link): Promise<void> {
  await stripe.switchOff(link.id);
  await saveLink(ctx, { ...link, active: false });
}

/** Longer than all calls to Stripe below can take together; only a killed server leaves the lock behind. */
const LOCK_MS = 5 * 60_000;

/** The button on the invoice. It never records a payment: only the check does. */
export async function createLink(ctx: Ctx, invoiceId: string): Promise<string> {
  if (!ctx.settings.enabled) throw new Error(ctx.t("error.off"));
  const stripe = stripeClient(ctx);
  if (!stripe) throw new Error(ctx.t("panel.noKey"));
  const lock = `busy:${invoiceId}`;
  if (!(await ctx.store.claim(lock, LOCK_MS))) throw new Error(ctx.t("error.busy"));
  try {
    const invoice = await ctx.data.invoices.get(invoiceId);
    if (!invoice?.number || !invoice.amountOwed) throw new Error(ctx.t("error.nothingOwed"));
    const amount = toMinor(invoice.amountOwed, invoice.currency);
    if (amount === null) throw new Error(ctx.t("error.amount", { amount: `${invoice.amountOwed} ${invoice.currency}` }));

    const links: Link[] = [];
    for (const stored of await storedLinks(ctx, invoiceId)) {
      const link = await findLink(ctx, stripe, stored);
      if (!link.unreachable) links.push(link);
    }
    if (links.some((link) => isCurrent(link, invoice))) return ctx.t("panel.exists");
    for (const link of links) {
      if (link.active) await switchOff(ctx, stripe, link);
      // Paid just before it was switched off: a new link would ask for the same money again
      for (const session of await sessionsOf(stripe, link.id, true)) {
        if (session.payment_status === "paid" && !(await ctx.store.get(paymentKey(session.payment_intent)))) throw new Error(ctx.t("error.arriving"));
      }
    }

    // Stripe took its time: a payment may have been recorded since
    const now = await ctx.data.invoices.get(invoiceId);
    if (now?.amountOwed !== invoice.amountOwed || now.currency !== invoice.currency) throw new Error(ctx.t("error.changed"));
    const { id, url } = await createOnce(ctx, stripe, invoiceId, {
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": invoice.currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": amount,
      "line_items[0][price_data][product_data][name]": ctx.t("link.name", { number: invoice.number }),
      "restrictions[completed_sessions][limit]": "1",
      // Other methods can take days to tell whether the money comes
      "payment_method_types[0]": "card",
      "metadata[invoiceId]": invoiceId,
      "metadata[invoiceNumber]": invoice.number,
    });
    await saveLink(ctx, {
      id, url, invoiceId, number: invoice.number, amount: invoice.amountOwed, currency: invoice.currency,
      mode: mode(ctx), active: true, keyId: keyId(ctx), unreachable: false,
    });
    return ctx.t("panel.created");
  } catch (e) {
    if (!(e instanceof StripeError)) throw e;
    ctx.log.error(`No payment link for invoice ${invoiceId}: ${e.message}`);
    throw new Error(ctx.t(e.permanent ? "error.stripe" : "error.stripeLater"), { cause: e });
  } finally {
    await ctx.store.delete(lock);
  }
}

/** When the answer got lost, the next click sends the same idempotency key, and Stripe answers with the link it already created. */
async function createOnce(ctx: Ctx, stripe: Stripe, invoiceId: string, params: Record<string, string>) {
  const pendingKey = `creating:${invoiceId}`;
  const request = JSON.stringify(params);
  const pending = await ctx.store.get<{ request: string; idempotencyKey: string }>(pendingKey);
  // Stripe refuses a key with other parameters
  const idempotencyKey = pending?.request === request ? pending.idempotencyKey : randomUUID();
  await ctx.store.set(pendingKey, { request, idempotencyKey });
  try {
    const link = await stripe.createLink(params, idempotencyKey);
    await ctx.store.delete(pendingKey);
    return link;
  } catch (e) {
    // Stripe repeats a 500 for this key for a day
    if (e instanceof StripeError && (e.permanent || e.status === 500)) await ctx.store.delete(pendingKey);
    throw e;
  }
}

/** The payments of a removed plugin are not recorded, so nobody should be able to pay. Admins are told about the links that stay on. */
export async function switchAllOff(ctx: Ctx): Promise<void> {
  const stripe = stripeClient(ctx);
  const left: string[] = [];
  for (const link of (await storedLinks(ctx)).filter((l) => l.active)) {
    if (!stripe) left.push(linkName(link));
    else await switchOff(ctx, stripe, link).catch(() => left.push(linkName(link)));
  }
  if (left.length) await ctx.notify({ roles: ["admin"], subject: ctx.t("alert.leftOn.subject"), text: ctx.t("alert.leftOn.text", { invoices: joinNames(left) }) });
}
