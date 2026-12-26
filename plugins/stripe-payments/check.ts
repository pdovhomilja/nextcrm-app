import { randomUUID } from "node:crypto";
import { PaymentRefusedError, type MessageParams } from "@nextcrm/plugin-sdk";
import { fromMinor } from "./amounts";
import { findLink, forgetLink, isCurrent, isWatched, joinNames, paymentKey, storedLinks, switchOff, type Link } from "./links";
import { keyId, mode, type Ctx } from "./settings";
import { sessionsOf, stripeClient, StripeError, type Stripe, type StripeCharge, type StripeDispute, type StripeRefund, type StripeSession } from "./stripe";

/** Shorter than the time between two checks, so that a killed one does not hold up the next. */
const LOCK_MS = 14 * 60_000;
/** No new link is looked at after this time, so that the check ends before its lock does. */
const WORK_MS = 10 * 60_000;
/** An outage is told when it lasts longer. */
const PATIENCE_MS = 2 * 3_600_000;
const DAY_MS = 24 * 3_600_000;

/** Something the check could not do. It is kept until it works again, so that it is told once. */
interface Problem { what: string; error: string; permanent: boolean; since: number; last: number; told: boolean }

/** The scheduled job: records what customers paid, switches off links nobody should pay any more, and tells admins what a person has to do. */
export async function check(ctx: Ctx): Promise<void> {
  const startedAt = Date.now();
  if (!(await ctx.store.claim("checking", LOCK_MS))) return;
  try {
    // What a check that was cut off could not tell
    await tellAdmins(ctx);
    const known = new Map((await ctx.store.list("problem:")).map((e) => [e.key, e.value as Problem]));
    /** What fails is tried again by the next check, and does not stop the rest. */
    const attempt = async (what: string, run: () => Promise<void>) => {
      const key = `problem:${what}`;
      const before = known.get(key);
      try {
        await run();
        if (before) await ctx.store.delete(key);
      } catch (e) {
        const error = e instanceof StripeError ? e.message : (e as Error).name;
        ctx.log.error(`${what}: ${error}`);
        const permanent = e instanceof StripeError && e.permanent;
        const isNew = !before || (permanent && error !== before.error);
        await ctx.store.set(key, { what, error: isNew ? error : before.error, permanent, since: before?.since ?? startedAt, last: startedAt, told: !isNew && before.told } satisfies Problem);
      }
    };

    const stripe = stripeClient(ctx);
    const links = await storedLinks(ctx);
    await attempt("Stripe key", async () => {
      if (!stripe && (ctx.settings.enabled || links.some((l) => l.active))) throw new StripeError("no usable key: it is missing or cannot be decrypted", 401);
    });
    if (stripe) {
      // Goes on where the last check ran out of time
      links.sort((a, b) => (a.id < b.id ? -1 : 1));
      const from = await ctx.store.get<string>("next");
      const first = Math.max(0, links.findIndex((l) => l.id >= (from ?? "")));
      const queue = [...links.slice(first), ...links.slice(0, first)];
      for (let i = 0; i < queue.length; i++) {
        const link = queue[i];
        if (Date.now() - startedAt > WORK_MS) break;
        // Before the link, so that one which stops the server does not stop every check
        await ctx.store.set("next", queue[i + 1]?.id ?? "");
        await attempt(`Link ${link.id} of invoice ${link.number}`, () => checkLink(ctx, stripe, link));
      }
      await attempt("Refunds", () => reportReturned<StripeRefund>(ctx, stripe, "refund", startedAt, (r) => ({ status: r.status })));
      await attempt("Disputes", () => reportReturned<StripeDispute>(ctx, stripe, "dispute", startedAt, (d) => ({ reason: d.reason })));
    }

    await tellAdmins(ctx);
  } finally {
    // Later the lock may be the one of the next check
    if (Date.now() - startedAt < LOCK_MS) await ctx.store.delete("checking");
  }
}

/** Mails what admins do not know yet. The same problem is mailed once a day at most, also when it comes and goes. */
async function tellAdmins(ctx: Ctx): Promise<void> {
  const told = new Map<string, number>();
  for (const { key, value } of await ctx.store.list("told:")) {
    if (Date.now() - (value as number) < DAY_MS) told.set(key, value as number);
    else await ctx.store.delete(key);
  }
  const name = (p: Problem) => `${p.what}: ${p.error}`;
  const due = (await ctx.store.list("problem:")).map((e) => ({ key: e.key, problem: e.value as Problem }))
    .filter(({ problem: p }) => !p.told && (p.permanent || p.last - p.since >= PATIENCE_MS));
  const lines = due.map((d) => name(d.problem)).filter((line) => !told.has(`told:${line}`));
  if (lines.length) await queueAlert(ctx, `failing:${randomUUID()}`, "failing", { error: [...lines.slice(0, 20), ...(lines.length > 20 ? ["…"] : [])].join("\n") });
  for (const line of lines) await ctx.store.set(`told:${line}`, Date.now());
  for (const { key, problem } of due) await ctx.store.set(key, { ...problem, told: true });

  const lost = await ctx.store.list("lost:");
  if (lost.length) {
    await queueAlert(ctx, lost[0].key, "unreachable", { invoices: joinNames(lost.map((e) => e.value as string)) });
    for (const { key } of lost) await ctx.store.delete(key);
  }
  await sendAlerts(ctx);
}

async function checkLink(ctx: Ctx, stripe: Stripe, stored: Link): Promise<void> {
  const link = await findLink(ctx, stripe, stored);
  if (link.unreachable) return;
  const sessions = await sessionsOf(stripe, link.id, link.active);
  const paid = sessions.filter((s) => s.payment_status === "paid");
  for (const session of paid) await recordPaid(ctx, stripe, link, session);

  if (!link.active) {
    // Read after the link was switched off: when nobody is on the payment page any more, nothing else can arrive
    if (sessions.every((s) => s.status === "expired" || s.payment_status === "paid")) await forgetLink(ctx, link);
    return;
  }
  const invoice = ctx.settings.enabled ? await ctx.data.invoices.get(link.invoiceId) : null;
  // A link that could not be reached for a while may have been replaced
  const hasOther = (await storedLinks(ctx, link.invoiceId)).some((l) => l.id !== link.id && isWatched(ctx, l) && isCurrent(l, invoice));
  // A customer may pay meanwhile: the next check reads all visits of a link that is off
  if (paid.length || hasOther || !isCurrent(link, invoice)) await switchOff(ctx, stripe, link);
}

/** Records a payment once. An alert is stored before the payment is marked as dealt with, so neither can get lost. */
async function recordPaid(ctx: Ctx, stripe: Stripe, link: Link, session: StripeSession): Promise<void> {
  const payment = session.payment_intent!;
  if (await ctx.store.get(paymentKey(payment))) return;
  const currency = session.currency.toUpperCase();
  const amount = fromMinor(session.amount_total, currency);
  // The session knows only when the customer opened the page
  const charge = (await stripe.list<StripeCharge>("/charges", { payment_intent: payment })).find((c) => c.status === "succeeded");
  if (!charge) throw new StripeError(`Stripe has no charge for payment ${payment}`, 0);

  const tell = (kind: AlertKind, params: MessageParams = {}) =>
    queueAlert(ctx, `payment:${payment}`, kind, { number: link.number, amount: `${amount} ${currency}`, payment, ...params });
  // Metadata can be changed in Stripe by hand. The invoice is the one the link was created for.
  if (session.payment_link !== link.id || session.metadata?.invoiceId !== link.invoiceId) {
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
  // It may have been returned already
  await ctx.store.set(`new-refund:${payment}`, payment);
  await ctx.store.set(`new-dispute:${payment}`, payment);
  await ctx.store.set(paymentKey(payment), { number: link.number });
}

/**
 * Refunds and disputes of the payments this plugin dealt with. Nothing changes in NextCRM. For a payment dealt with just now all
 * are read, because it may be old; for the others those since the last time.
 */
async function reportReturned<T extends StripeRefund | StripeDispute>(ctx: Ctx, stripe: Stripe, kind: "refund" | "dispute", startedAt: number, params: (row: T) => MessageParams) {
  const report = async (filter: Record<string, string>) => {
    for (const row of await stripe.list<T>(`/${kind}s`, filter)) {
      const known = await ctx.store.get<{ number: string }>(paymentKey(row.payment_intent));
      if (!known || (await ctx.store.get(`${kind}:${row.id}`))) continue;
      const currency = row.currency.toUpperCase();
      await queueAlert(ctx, `${kind}:${row.id}`, kind, { number: known.number, amount: `${fromMinor(row.amount, currency)} ${currency}`, payment: row.payment_intent!, ...params(row) });
      await ctx.store.set(`${kind}:${row.id}`, true);
    }
  };
  let failed: unknown;
  for (const { key, value } of await ctx.store.list(`new-${kind}:`)) {
    try {
      await report({ payment_intent: value as string });
    } catch (e) {
      // A payment of another account cannot be looked up; anything else is tried again
      if (!(e instanceof StripeError && e.missing)) { failed = e; continue; }
    }
    await ctx.store.delete(key);
  }
  // An hour back, in case the clocks differ
  const from = Math.floor(startedAt / 1000) - 3600;
  // Per key: under the key of another account nothing is seen of this one. A new key begins where the oldest one is.
  const cursors = `since-${kind}:${mode(ctx)}:`;
  const all = (await ctx.store.list(cursors)).map((e) => e.value as number);
  const since = (await ctx.store.get<number>(cursors + keyId(ctx))) ?? Math.min(from, ...all);
  await report({ "created[gte]": String(since) });
  await ctx.store.set(cursors + keyId(ctx), from);
  if (failed) throw failed;
}

type AlertKind = "overpaid" | "overpaidUnknown" | "refused" | "refund" | "dispute" | "failing" | "unreachable";
const queueAlert = (ctx: Ctx, key: string, kind: AlertKind, params: MessageParams) =>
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
