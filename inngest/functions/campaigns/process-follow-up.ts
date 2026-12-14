import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { markFollowUpDone } from "@/lib/campaigns/follow-up-dates";
import { createSends, followUpRecipients } from "@/lib/campaigns/recipients";
import { campaignSkipReason } from "@/lib/authz/scopes/campaign-not-deleted";

export const campaignProcessFollowUp = inngest.createFunction(
  {
    id: "campaign-process-follow-up",
    name: "Campaign: Process Follow-up",
    triggers: [{ event: "campaigns/follow-up" }],
    cancelOn: [
      { event: "campaigns/deleted", match: "data.campaignId" },
      // Resume goes through campaigns/send-now, which dispatches every follow-up again.
      { event: "campaigns/paused", match: "data.campaignId" },
    ],
    // A run that failed for good ends the wait. Emails it already created keep the approval
    // lock themselves, as long as they are queued or sending.
    onFailure: async ({ event, step }) => {
      const { stepId } = event.data.event.data as { stepId: string };
      await step.run("mark-follow-up-failed", () =>
        prismadb.crm_campaign_steps.updateMany({ where: { id: stepId }, data: { scheduled_at: null } })
      );
    },
  },
  async ({ event, step }) => {
    const { campaignId, stepId, scheduledAt } = event.data as {
      campaignId: string;
      stepId: string;
      scheduledAt: string;
    };

    await step.sleepUntil("wait-for-follow-up-time", new Date(scheduledAt));

    const [campaign, followUpStep] = await step.run("load-step", async () => {
      return Promise.all([
        prismadb.crm_campaigns.findUnique({ where: { id: campaignId }, select: { status: true, deletedAt: true } }),
        prismadb.crm_campaign_steps.findUnique({ where: { id: stepId } }),
      ]);
    });

    const skipReason = campaign && campaignSkipReason(campaign);
    if (!campaign || skipReason || !followUpStep) {
      return { skipped: true, reason: skipReason ?? campaign?.status };
    }

    // Get step 0 to determine eligible recipients
    const step0 = await step.run("get-step-0", async () => {
      return prismadb.crm_campaign_steps.findFirst({ where: { campaign_id: campaignId, order: 0 } });
    });
    if (!step0) return { skipped: true, reason: "no step 0" };

    const eligibleTargets = await step.run("follow-up-recipients", () =>
      followUpRecipients(step0.id, followUpStep.send_to)
    );

    if (eligibleTargets.length === 0) {
      await step.run("mark-follow-up-done", () => markFollowUpDone(stepId));
      return { dispatched: 0, reason: "no eligible recipients" };
    }

    const sendRecords = await step.run("create-send-records", () => createSends(campaignId, stepId, eligibleTargets));

    await step.sendEvent(
      "fan-out-follow-up-sends",
      sendRecords.map((s) => ({
        name: "campaigns/send-step" as const,
        data: { sendId: s.id, campaignId },
      }))
    );

    await step.run("mark-follow-up-done", () => markFollowUpDone(stepId));

    return { dispatched: sendRecords.length };
  }
);
