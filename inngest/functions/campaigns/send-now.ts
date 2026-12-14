import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { markFollowUpsWaiting } from "@/lib/campaigns/follow-up-dates";
import { createSends, listRecipients } from "@/lib/campaigns/recipients";
import { campaignSkipReason } from "@/lib/authz/scopes/campaign-not-deleted";
import { markCampaignSentIfStep0Done } from "@/lib/campaigns/mark-campaign-sent";

// Same logic as schedule-send but without sleepUntil
export const campaignSendNow = inngest.createFunction(
  {
    id: "campaign-send-now",
    name: "Campaign: Send Now",
    triggers: [{ event: "campaigns/send-now" }],
  },
  async ({ event, step }) => {
    const { campaignId } = event.data as { campaignId: string };

    const campaign = await step.run("check-campaign-status", async () => {
      return prismadb.crm_campaigns.findUnique({
        where: { id: campaignId },
        select: { status: true, deletedAt: true },
      });
    });
    const skipReason = campaign && campaignSkipReason(campaign);
    if (!campaign || skipReason) return { skipped: true, reason: skipReason ?? "campaign not found" };

    const step0 = await step.run("get-step-0", async () => {
      return prismadb.crm_campaign_steps.findFirst({ where: { campaign_id: campaignId, order: 0 } });
    });
    if (!step0) return { skipped: true, reason: "no step 0" };

    const targets = await step.run("resolve-recipients", () => listRecipients(campaignId));

    const sendRecords = await step.run("create-and-fan-out", () => createSends(campaignId, step0.id, targets));

    const followUpSteps = await step.run("mark-follow-ups-waiting", () => markFollowUpsWaiting(campaignId, new Date()));

    await step.sendEvent(
      "fan-out-sends-now",
      sendRecords.map((s) => ({
        name: "campaigns/send-step" as const,
        data: { sendId: s.id, campaignId },
      }))
    );

    if (followUpSteps.length > 0) {
      await step.sendEvent(
        "schedule-follow-ups",
        followUpSteps.map((s) => ({
          name: "campaigns/follow-up" as const,
          data: {
            campaignId,
            stepId: s.id,
            scheduledAt: new Date(s.scheduled_at!).toISOString(),
          },
        }))
      );
    }

    // With no recipients no send-step runs, so nothing else would finish the campaign.
    await step.run("mark-campaign-sent", () => markCampaignSentIfStep0Done(campaignId));

    return { dispatched: sendRecords.length, followUps: followUpSteps.length };
  }
);
