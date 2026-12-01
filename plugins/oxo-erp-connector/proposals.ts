import type { Ctx } from "./settings";
import { K, type AccountLink, type Proposal } from "./store";
import { queueJob } from "./jobs";

/** The open proposal for this exact pair; a stale, decided, forged or already linked pair is refused. */
async function open(ctx: Ctx, input: Record<string, string>): Promise<{ id: number; p: Proposal }> {
  const id = Number(input.customerId);
  const p = Number.isInteger(id) ? await ctx.store.get<Proposal>(K.proposal(id)) : null;
  if (!p || p.decided || p.accountId !== input.accountId) throw new Error(ctx.t("proposals.gone"));
  // Linked meanwhile (an order send links on its own) or the account deleted: deciding would change nothing.
  if (await ctx.store.get(K.customer(id))) throw new Error(ctx.t("proposals.linked"));
  const account = await ctx.data.accounts.get(p.accountId);
  if (!account || account.deletedAt != null) throw new Error(ctx.t("proposals.gone"));
  return { id, p };
}

async function decide(ctx: Ctx, input: Record<string, string>, now: Date, decided: "confirmed" | "rejected"): Promise<void> {
  const { id, p } = await open(ctx, input);
  if (decided === "confirmed") {
    // Another customer may have been linked to this account first: an account is never shared.
    const link = await ctx.store.get<AccountLink>(K.account(p.accountId));
    if (link && link.customerId !== id) throw new Error(ctx.t("proposals.taken"));
  }
  await ctx.store.set((decided === "confirmed" ? K.confirmed : K.rejected)(id, p.accountId), { at: now.toISOString() });
  // Kept until the next sync: it re-reads the customer from here (OXO ERP may not change it).
  await ctx.store.set(K.proposal(id), { ...p, decided } satisfies Proposal);
  ctx.log.info(`Link proposal ${decided}`, { customerId: id, accountId: p.accountId });
  await queueJob(ctx, now);
}

/** The next sync links the pair through the usual path (fields, AccountLink). */
export async function confirmProposal(ctx: Ctx, input: Record<string, string>, now: Date): Promise<string> {
  await decide(ctx, input, now, "confirmed");
  return ctx.t("proposals.confirmedDone");
}

/** The pair is never proposed again; the next sync gives the customer its own account, as with no match. */
export async function rejectProposal(ctx: Ctx, input: Record<string, string>, now: Date): Promise<string> {
  await decide(ctx, input, now, "rejected");
  return ctx.t("proposals.rejectedDone");
}

/** Confirms every open proposal through confirmProposal; a pair it refuses (linked, account gone, taken) is skipped. */
export async function confirmAllProposals(ctx: Ctx, now: Date): Promise<{ confirmed: number; skipped: number }> {
  let confirmed = 0, skipped = 0;
  for (const { value } of await ctx.store.list("proposal:")) {
    const p = value as Proposal;
    if (p.decided) continue;
    try {
      await confirmProposal(ctx, { customerId: String(p.customerId), accountId: p.accountId }, now);
      confirmed++;
    } catch (e) {
      skipped++;
      ctx.log.info("Link proposal skipped", { customerId: p.customerId, accountId: p.accountId, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return { confirmed, skipped };
}
