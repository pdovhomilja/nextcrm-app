import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { inLiveListOf, reachableTargetWhere, subscribedTargetsInclude } from "@/lib/campaigns/recipient-filters";

// Who a campaign mails, read when it sends: live (not archived) targets in its
// live target lists. Used by send-now, schedule-send, process-follow-up and send-step.

/**
 * The recipients a campaign's first email still needs a send for, one per address.
 * An address that already has one is left out, so a resumed campaign does not mail
 * it again through another target.
 */
export async function resolveRecipients(campaignId: string, step0Id: string) {
  const [lists, sends] = await Promise.all([
    prismadb.crm_TargetLists.findMany({
      where: { deletedAt: null, campaign_lists: { some: { campaign_id: campaignId } } },
      include: subscribedTargetsInclude(),
    }),
    prismadb.crm_campaign_sends.findMany({ where: { step_id: step0Id }, select: { email: true } }),
  ]);
  const seen = new Set(sends.map((s) => s.email));
  const unique: Array<{ id: string; email: string }> = [];
  for (const list of lists) {
    for (const t of list.targets) {
      if (t.target.email && !seen.has(t.target.email)) {
        seen.add(t.target.email);
        unique.push({ id: t.target.id, email: t.target.email });
      }
    }
  }
  return unique;
}

/**
 * The target each matching send may go to now. That is its own target, or, when that
 * one was archived (or is only in archived lists), another live target with the same
 * address in a live list of the campaign and no send for `stepId` yet. A send with
 * neither is left out, and so is one whose recipient opted out or unsubscribed.
 */
export async function liveRecipients(campaignId: string, stepId: string, where: Prisma.crm_campaign_sendsWhereInput) {
  const reachable = reachableTargetWhere(campaignId);
  const find = (target: Prisma.crm_TargetsWhereInput) =>
    prismadb.crm_campaign_sends.findMany({
      where: { AND: [where, { campaign_id: campaignId, unsubscribed_at: null, target: { do_not_email: false, AND: [target] } }] },
      select: { target_id: true, email: true },
    });
  const [own, lost] = [await find(reachable), await find({ NOT: reachable })];
  if (lost.length === 0) return own;

  const standIns = await prismadb.crm_Targets.findMany({
    where: {
      email: { in: lost.map((s) => s.email) },
      do_not_email: false,
      deletedAt: null,
      target_lists: inLiveListOf(campaignId),
      campaign_sends: { none: { step_id: stepId } },
    },
    select: { id: true, email: true },
  });
  const idByEmail = new Map(standIns.map((t) => [t.email, t.id]));
  return [
    ...own,
    ...lost.flatMap(({ email }) => {
      const target_id = idByEmail.get(email);
      return target_id ? [{ target_id, email }] : [];
    }),
  ];
}
