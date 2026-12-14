import { prismadb } from "@/lib/prisma";

// A follow-up waits in Inngest, where the approval lock cannot see it, so its step says it:
// scheduled_at without sent_at means that it was dispatched and has not run yet.

/** Marks the follow-ups as waiting. Call it before the first email goes out, which can end the campaign. */
export async function markFollowUpsWaiting(campaignId: string, from: Date) {
  const steps = await prismadb.crm_campaign_steps.findMany({
    where: { campaign_id: campaignId, order: { gt: 0 } },
    orderBy: { order: "asc" },
  });
  return Promise.all(
    steps.map((s) =>
      prismadb.crm_campaign_steps.update({
        where: { id: s.id },
        data: { scheduled_at: new Date(from.getTime() + s.delay_days * 86_400_000), sent_at: null },
        select: { id: true, scheduled_at: true },
      })
    )
  );
}

/** The follow-up ran: it created its sends, or there was nobody to mail. */
export const markFollowUpDone = (stepId: string) =>
  prismadb.crm_campaign_steps.updateMany({ where: { id: stepId }, data: { sent_at: new Date() } });
