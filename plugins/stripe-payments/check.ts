import { PaymentRefusedError, type MessageParams } from "@nextcrm/plugin-sdk";
import { fromMinor } from "./amounts";
import { forgetLink, isCurrent, paymentKey, saveLink, sinceKey, storedLinks, type Link } from "./links";
import type { Ctx } from "./settings";
import { sessionsOf, stripeClient, StripeError, type Stripe, type StripeCharge, type StripeDispute, type StripeRefund, type StripeSession } from "./stripe";

/** Shorter than the time between two checks, so that a killed one does not hold up the next. */
const LOCK_MS = 14 * 60_000;

/** The scheduled job: records what customers paid, switches off links nobody should pay any more, and tells admins what a person has to do. */
export async function check(ctx: Ctx): Promise<void> {
  const stripe = stripeClient(ctx);
  if (!stripe) return;
  if (!(await ctx.store.claim("checking", LOCK_MS))) return;
  try {
    const errors: unknown[] = [];
    /** What fails is tried again by the next check, and does not stop the rest. */
    const attempt = async (what: string, run: () => Promise<void>) => {
      try {
        await run();
      } catch (e) {
        errors.push(e);
        ctx.log.error(`${what} failed`, { error: e instanceof StripeError ? e.message : (e as Error).name });
      }
    };
    const startedAt = Math.floor(Date.now() / 1000);
    for (const link of await storedLinks(ctx)) await attempt(`Check of the link of invoice ${link.number}`, () => checkLink(ctx, stripe, link));

    const since = await ctx.store.get<number>(sinceKey(ctx));
    if (since) {
      await attempt("Check of refunds", () => reportReturned<StripeRefund>(ctx, stripe, "refund", since, (r) => ({ status: r.status })));
      await attempt("Check of disputes", () => reportReturned<StripeDispute>(ctx, stripe, "dispute", since, (d) => ({ reason: d.reason })));
      // An hour back, in case the clocks differ. After an error everything is read again: a payment may not be known yet.
      if (!errors.length) await ctx.store.set(sinceKey(ctx), startedAt - 3600);
    }

    await reportFailing(ctx, errors);
    await sendAlerts(ctx);
  } finally {
    await ctx.store.delete("checking");
  }
}

async function checkLink(ctx: Ctx, stripe: Stripe, link: Link): Promise<void> {
  const sessions = await sessionsOf(stripe, link.id);
  const paid = sessions.filter((s) => s.payment_status === "paid");
  for (const session of paid) await recordPaid(ctx, stripe, link, session);

  if (!link.active) {
    // Read after the link was switched off: when nobody is on the payment page any more, nothing else can arrive
    if (sessions.every((s) => s.status === "expired" || s.payment_status === "paid")) await forgetLink(ctx, link);
    return;
  }
  const invoice = ctx.settings.enabled ? await ctx.data.invoices.get(link.invoiceId) : null;
  if (paid.length || !isCurrent(link, invoice)) {
    await stripe.switchOff(link.id);
    await saveLink(ctx, { ...link, active: false });
  }
}

/** Records a payment once. An alert is stored before the payment is marked as dealt with, so neither can get lost. */
async function recordPaid(ctx: Ctx, stripe: Stripe, link: Link, session: StripeSession): Promise<void> {
  const payment = session.payment_intent!;
  if (await ctx.store.get(paymentKey(payment))) return;
  const currency = session.currency.toUpperCase();
  const amount = fromMinor(session.amount_total, currency);
  // The session knows only when the customer opened the page
  const charge = (await stripe.list<StripeCharge>("/charges", { payment_intent: payment })).find((c) => c.status === "succeeded");
  if (!charge) throw new StripeError("Stripe has no charge for a paid session", 0);

  const tell = (kind: string, params: MessageParams = {}) =>
    queueAlert(ctx, `payment:${payment}`, kind, { number: link.number, amount: `${amount} ${currency}`, payment, ...params });
  // Metadata can be changed in Stripe by hand. The invoice is the one the link was created for.
  if (session.payment_link !== link.id || session.metadata.invoiceId !== link.invoiceId) {
    await tell("refused", { reason: ctx.t("reason.mismatch") });
  } else {
    try {
      const { overpaid } = await ctx.data.invoices.recordPayment({
        invoiceId: link.invoiceId, externalId: payment, amount, currency, paidAt: new Date(charge.created * 1000), method: "Card",
      });
      if (overpaid === null) await tell("overpaidUnknown");
      else if (overpaid !== "0.00") await tell("overpaid", { overpaid: `${overpaid} ${currency}` });
    } catch (e) {
      if (!(e instanceof PaymentRefusedError)) throw e;
      await tell("refused", { reason: ctx.t(`reason.${e.code}`) });
    }
  }
  await ctx.store.set(paymentKey(payment), { number: link.number });
}

/** Refunds and disputes of the payments this plugin dealt with. Nothing changes in NextCRM. */
async function reportReturned<T extends StripeRefund | StripeDispute>(ctx: Ctx, stripe: Stripe, kind: "refund" | "dispute", since: number, params: (row: T) => MessageParams) {
  for (const row of await stripe.list<T>(`/${kind}s`, { "created[gte]": String(since) })) {
    const known = await ctx.store.get<{ number: string }>(paymentKey(row.payment_intent));
    if (!known || (await ctx.store.get(`${kind}:${row.id}`))) continue;
    const currency = row.currency.toUpperCase();
    await queueAlert(ctx, `${kind}:${row.id}`, kind, { number: known.number, amount: `${fromMinor(row.amount, currency)} ${currency}`, payment: row.payment_intent!, ...params(row) });
    await ctx.store.set(`${kind}:${row.id}`, true);
  }
}

/** One alert when Stripe refuses the plugin, for example after the key was deleted, and the next only after it worked again. */
async function reportFailing(ctx: Ctx, errors: unknown[]) {
  const refused = errors.find((e): e is StripeError => e instanceof StripeError && e.permanent);
  if (!errors.length) await ctx.store.delete("failing");
  else if (refused && !(await ctx.store.get("failing"))) {
    await queueAlert(ctx, "failing", "failing", { error: refused.message });
    await ctx.store.set("failing", true);
  }
}

const queueAlert = (ctx: Ctx, key: string, kind: string, params: MessageParams) =>
  ctx.store.set(`alert:${key}`, { subject: ctx.t(`alert.${kind}.subject`, params), text: ctx.t(`alert.${kind}.text`, params) });

/** An alert leaves the queue once it was mailed. One that could not be mailed waits for the next check. */
async function sendAlerts(ctx: Ctx) {
  for (const { key, value } of await ctx.store.list("alert:")) {
    try {
      await ctx.notify({ roles: ["admin"], ...(value as { subject: string; text: string }) });
      await ctx.store.delete(key);
    } catch (e) {
      ctx.log.error("An alert could not be sent, the next check tries again", { alert: key, error: String(e) });
    }
  }
}
