import { PaymentRefusedError, type MessageParams } from "@nextcrm/plugin-sdk";
import { formatXno } from "./nano";
import { incoming, sendBlock, SourceError } from "./node";
import { forgetQuote, isWatched, saveQuote, SKEW_MS, storedQuotes, utc, type Quote } from "./quotes";
import type { Ctx } from "./settings";

/** Shorter than the time between two checks. */
const LOCK_MS = 4 * 60_000;
/** An outage is told when it lasts longer. */
const PATIENCE_MS = 2 * 3_600_000;
const DAY_MS = 24 * 3_600_000;

interface Problem { error: string; since: number; told: number | null }

/** The scheduled job: records the payments that match a quote, and tells admins about those it cannot record. */
export async function check(ctx: Ctx): Promise<void> {
  if (!(await ctx.store.claim("checking", LOCK_MS))) return;
  try {
    const now = Date.now();
    const quotes = await storedQuotes(ctx);
    for (const q of quotes.filter((q) => !isWatched(q, now))) await forgetQuote(ctx, q);
    const watched = quotes.filter((q) => isWatched(q, now));
    // Nothing can be paid: the node is not asked
    if (watched.length) {
      try {
        for (const account of Array.from(new Set(watched.map((q) => q.account)))) await checkAccount(ctx, account, watched.filter((q) => q.account === account));
        await ctx.store.delete("problem");
      } catch (e) {
        if (!(e instanceof SourceError)) throw e;
        ctx.log.error(`Nano payments could not be checked: ${e.message}`);
        await noteProblem(ctx, e.message, now);
      }
    }
    await sendAlerts(ctx);
  } finally {
    await ctx.store.delete("checking");
  }
}

async function checkAccount(ctx: Ctx, account: string, quotes: Quote[]): Promise<void> {
  const byRaw = new Map(quotes.map((q) => [q.raw, q]));
  for (const [hash, raw] of Array.from(await incoming(ctx, account))) {
    const quote = byRaw.get(raw.toString());
    if (!quote || (await ctx.store.get(paymentKey(hash)))) continue;
    const block = await sendBlock(ctx, hash);
    // The next check looks again
    if (!block.confirmed) continue;
    if (!block.isSend || block.to !== account || block.amount !== raw) {
      await ctx.store.set(paymentKey(hash), { ignored: "not a matching send" });
      continue;
    }
    const at = block.at ?? Date.now();
    // An older payment of the same amount was not made for this quote
    if (at < quote.createdAt - SKEW_MS) {
      await ctx.store.set(paymentKey(hash), { ignored: "older than the quote" });
      continue;
    }
    await settle(ctx, quote, hash, at);
    // Another payment of the same amount is not this quote's any more
    byRaw.set(raw.toString(), { ...quote, paidBy: quote.paidBy ?? hash });
  }
}

/** Records a payment once. The alert is stored before the payment is marked as dealt with, so neither can get lost. */
async function settle(ctx: Ctx, quote: Quote, hash: string, at: number): Promise<void> {
  const tell = (kind: AlertKind, params: MessageParams = {}) =>
    queueAlert(ctx, `payment:${hash}`, kind, { number: quote.number, amount: `${formatXno(BigInt(quote.raw))} XNO`, owed: `${quote.amount} ${quote.currency}`, block: hash, ...params });
  if (quote.paidBy && quote.paidBy !== hash) {
    await tell("refused", { reason: ctx.t("reason.again") });
  } else if (at > quote.expiresAt + SKEW_MS) {
    await tell("late", { expired: utc(quote.expiresAt) });
  } else {
    try {
      const { overpaid } = await ctx.data.invoices.recordPayment({
        invoiceId: quote.invoiceId, externalId: hash, amount: quote.amount, currency: quote.currency, paidAt: new Date(Math.min(at, Date.now())), method: "Nano (XNO)",
      });
      if (overpaid === null) await tell("overpaidUnknown");
      else if (overpaid !== "0.00") await tell("overpaid", { overpaid: `${overpaid} ${quote.currency}` });
    } catch (e) {
      if (!(e instanceof PaymentRefusedError)) throw e;
      await tell("refused", { reason: ctx.t(`reason.${e.code}`) });
    }
    await saveQuote(ctx, { ...quote, paidBy: hash });
  }
  await ctx.store.set(paymentKey(hash), { invoiceId: quote.invoiceId, number: quote.number });
}

const paymentKey = (hash: string) => `payment:${hash}`;

/** A failure is told when it has lasted two hours, and then once a day while it lasts. */
async function noteProblem(ctx: Ctx, error: string, now: number): Promise<void> {
  const before = await ctx.store.get<Problem>("problem");
  const problem: Problem = { error, since: before?.since ?? now, told: before?.told ?? null };
  if (now - problem.since >= PATIENCE_MS && (problem.told === null || now - problem.told >= DAY_MS)) {
    await queueAlert(ctx, `failing:${now}`, "failing", { error, since: utc(problem.since) });
    problem.told = now;
  }
  await ctx.store.set("problem", problem);
}

type AlertKind = "overpaid" | "overpaidUnknown" | "refused" | "late" | "failing";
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
