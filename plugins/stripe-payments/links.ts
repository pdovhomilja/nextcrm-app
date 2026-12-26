import type { InvoiceRecord } from "@nextcrm/plugin-sdk";
import { toMinor } from "./amounts";
import { mode, type Ctx } from "./settings";
import { sessionsOf, stripeClient, StripeError } from "./stripe";

/** A payment link this plugin created. It is kept until no customer can pay with it any more. */
export interface Link {
  id: string;
  url: string;
  invoiceId: string;
  number: string;
  amount: string;
  currency: string;
  /** False once it was switched off in Stripe. */
  active: boolean;
}

const linkKey = (ctx: Ctx, link: Link) => `link:${mode(ctx)}:${link.invoiceId}:${link.id}`;
export const saveLink = (ctx: Ctx, link: Link) => ctx.store.set(linkKey(ctx, link), link);
export const forgetLink = (ctx: Ctx, link: Link) => ctx.store.delete(linkKey(ctx, link));
/** The links of one invoice, or all of them. */
export async function storedLinks(ctx: Ctx, invoiceId?: string): Promise<Link[]> {
  return (await ctx.store.list(`link:${mode(ctx)}:${invoiceId ? `${invoiceId}:` : ""}`)).map((e) => e.value as Link);
}

/** Set once a payment was dealt with, with its invoice, so that a refund or dispute can be matched to it. */
export const paymentKey = (paymentIntent: string | null) => `payment:${paymentIntent}`;
/** Refunds and disputes are read from this moment on, in seconds. */
export const sinceKey = (ctx: Ctx) => `since:${mode(ctx)}`;

/** Whether a customer may still pay with the link: it asks for exactly what is owed. */
export const isCurrent = (link: Link, invoice: InvoiceRecord | null) =>
  link.active && invoice?.amountOwed === link.amount && invoice.currency === link.currency;

/** Longer than all calls to Stripe below can take together; only a killed server leaves the lock behind. */
const LOCK_MS = 5 * 60_000;

/** The button on the invoice. It never records a payment: only the check does. */
export async function createLink(ctx: Ctx, invoiceId: string): Promise<string> {
  const stripe = stripeClient(ctx);
  if (!stripe || !ctx.settings.enabled) throw new Error(ctx.t("error.off"));
  const lock = `busy:${invoiceId}`;
  if (!(await ctx.store.claim(lock, LOCK_MS))) throw new Error(ctx.t("error.busy"));
  try {
    const invoice = await ctx.data.invoices.get(invoiceId);
    if (!invoice?.number || !invoice.amountOwed) throw new Error(ctx.t("error.nothingOwed"));
    const amount = toMinor(invoice.amountOwed, invoice.currency);
    if (amount === null) throw new Error(ctx.t("error.amount", { amount: `${invoice.amountOwed} ${invoice.currency}` }));

    const links = await storedLinks(ctx, invoiceId);
    if (links.some((link) => isCurrent(link, invoice))) return ctx.t("panel.exists");
    for (const link of links) {
      if (link.active) {
        await stripe.switchOff(link.id);
        await saveLink(ctx, { ...link, active: false });
      }
      // Paid just before it was switched off: a new link would ask for the same money again
      for (const session of await sessionsOf(stripe, link.id)) {
        if (session.payment_status === "paid" && !(await ctx.store.get(paymentKey(session.payment_intent)))) throw new Error(ctx.t("error.arriving"));
      }
    }

    if (!(await ctx.store.get(sinceKey(ctx)))) await ctx.store.set(sinceKey(ctx), Math.floor(Date.now() / 1000));
    const { id, url } = await stripe.createLink({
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
    await saveLink(ctx, { id, url, invoiceId, number: invoice.number, amount: invoice.amountOwed, currency: invoice.currency, active: true });
    return ctx.t("panel.created");
  } catch (e) {
    if (!(e instanceof StripeError)) throw e;
    ctx.log.error(`No payment link for invoice ${invoiceId}: ${e.message}`);
    throw new Error(ctx.t(e.permanent ? "error.stripe" : "error.stripeLater"), { cause: e });
  } finally {
    await ctx.store.delete(lock);
  }
}

/** The payments of a removed plugin are not recorded, so nobody should be able to pay. */
export async function switchAllOff(ctx: Ctx): Promise<void> {
  const stripe = stripeClient(ctx);
  if (!stripe) return;
  for (const link of await storedLinks(ctx)) {
    if (link.active) await stripe.switchOff(link.id).catch((e) => ctx.log.error(`Link of invoice ${link.number}: ${e.message}`));
  }
}
