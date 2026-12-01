import type { Ctx } from "./settings";
import { K, type Proposal } from "./store";
import { queueJob } from "./jobs";

/** A pair confirm or reject refuses (gone, linked, taken); Confirm all counts it as skipped, any other error fails the action. */
class Refusal extends Error {}

/** The stored proposal for this exact pair; a stale, forged or already linked pair is refused. */
async function stored(ctx: Ctx, input: Record<string, string>): Promise<{ id: number; p: Proposal }> {
  const id = Number(input.partnerId);
  const p = Number.isInteger(id) ? await ctx.store.get<Proposal>(K.proposal(id)) : null;
  if (!p || p.accountId !== input.accountId) throw new Refusal(ctx.t("proposals.gone"));
  // Linked meanwhile (an order send links on its own) or the account deleted: deciding would change nothing.
  if (await ctx.store.get(K.partner(id))) throw new Refusal(ctx.t("proposals.linked"));
  const account = await ctx.data.accounts.get(p.accountId);
  if (!account || account.deletedAt != null) throw new Refusal(ctx.t("proposals.gone"));
  return { id, p };
}

/** The next sync links the pair through the usual path (fields, AccountLink, people); the sync is queued now. */
export async function confirmProposal(ctx: Ctx, input: Record<string, string>, now: Date): Promise<string> {
  const { id, p } = await stored(ctx, input);
  // Another customer may have been confirmed onto this account first: an account is never shared.
  const link = await ctx.store.get<{ partnerId: number }>(K.account(p.accountId));
  if (link && link.partnerId !== id) throw new Refusal(ctx.t("proposals.taken"));
  await ctx.store.set(K.confirmed(id, p.accountId), { at: now.toISOString() });
  await ctx.store.delete(K.proposal(id));
  ctx.log.info("Link proposal confirmed", { partnerId: id, accountId: p.accountId });
  await queueJob(ctx, "sync", now);
  return ctx.t("proposals.confirmedDone");
}

/** The pair is never proposed again; the next sync gives the customer its own account, as with no match. */
export async function rejectProposal(ctx: Ctx, input: Record<string, string>, now: Date): Promise<string> {
  const { id, p } = await stored(ctx, input);
  await ctx.store.set(K.rejected(id, p.accountId), { at: now.toISOString() });
  await ctx.store.delete(K.proposal(id));
  ctx.log.info("Link proposal rejected", { partnerId: id, accountId: p.accountId });
  await queueJob(ctx, "sync", now);
  return ctx.t("proposals.rejectedDone");
}

/** Confirms every open proposal through confirmProposal; a pair it refuses (linked, account gone, taken) is skipped. */
export async function confirmAllProposals(ctx: Ctx, now: Date): Promise<{ confirmed: number; skipped: number }> {
  let confirmed = 0, skipped = 0;
  for (const { value } of await ctx.store.list("proposal:")) {
    const p = value as Proposal;
    try {
      await confirmProposal(ctx, { partnerId: String(p.partnerId), accountId: p.accountId }, now);
      confirmed++;
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      skipped++;
      ctx.log.info("Link proposal skipped", { partnerId: p.partnerId, accountId: p.accountId, reason: e.message });
    }
  }
  return { confirmed, skipped };
}
