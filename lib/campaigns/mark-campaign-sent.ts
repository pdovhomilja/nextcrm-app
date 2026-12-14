import type { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";

/** Sends that can still go out: not those of someone who opted out, which send-step withholds. */
export const WAITING_SENDS = {
  status: { in: ["queued", "sending"] },
  unsubscribed_at: null,
  target: { do_not_email: false },
} satisfies Prisma.crm_campaign_sendsWhereInput;

// A campaign is finished once step 0 is finished: no step-0 send is still
// waiting to go out (queued, or sending: claimed by a run, mail in flight). A
// queued send to a recipient who unsubscribed or is globally suppressed is not
// waiting: send-step withholds it (sendStepSkipReason). One to an archived recipient
// is, until its send-step marks it "skipped".
// sent / delivered / bounced / failed / unknown / skipped all count as finished. With nothing
// but withheld sends the campaign mailed nobody: "no_recipients", not "sent".
// Conditional write: only a "sending" campaign moves, so concurrent send-steps
// are idempotent and a paused or deleted campaign is never overwritten.
export async function markCampaignSentIfStep0Done(campaignId: string) {
  const waiting = await prismadb.crm_campaign_sends.count({
    where: {
      campaign_id: campaignId,
      step: { order: 0 },
      ...WAITING_SENDS,
    },
  });
  if (waiting > 0) return { marked: false };
  const tried = await prismadb.crm_campaign_sends.count({
    where: { campaign_id: campaignId, step: { order: 0 }, status: { notIn: ["queued", "skipped"] } },
  });
  const { count } = await prismadb.crm_campaigns.updateMany({
    where: { id: campaignId, status: "sending", deletedAt: null },
    data: { status: tried > 0 ? "sent" : "no_recipients", sent_at: new Date() },
  });
  return { marked: count > 0 };
}
