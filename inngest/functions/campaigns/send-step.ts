import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import resendHelper from "@/lib/resend";
import { resolveMergeTags } from "@/lib/campaigns/merge-tags";
import { renderCampaignEmail } from "@/lib/campaigns/render-email";
import { sendStepSkipReason } from "@/lib/campaigns/recipient-filters";
import { claimSend, isWithheld } from "@/lib/campaigns/recipients";
import { campaignSkipReason } from "@/lib/authz/scopes/campaign-not-deleted";
import { buildUnsubscribeUrl } from "@/lib/campaigns/unsubscribe-url";
import { markCampaignSentIfStep0Done } from "@/lib/campaigns/mark-campaign-sent";

// Resend answered that it did not take the mail. Anything else may have been accepted: no
// answer, a server error, or a key that Resend has already seen.
const isRefusal = ({ name, statusCode }: { name: string; statusCode: number | null }) =>
  statusCode !== null && statusCode >= 400 && statusCode < 500 &&
  name !== "concurrent_idempotent_requests" && name !== "invalid_idempotent_request";

/** Marks an answer from Resend among the errors that end a run. */
const RESEND = "Resend: ";

export const campaignSendStep = inngest.createFunction(
  {
    id: "campaign-send-step",
    name: "Campaign: Send Step",
    triggers: [{ event: "campaigns/send-step" }],
    // A thrown error (network, Resend 5xx, resendHelper) fails the run after its
    // retries and leaves the send queued or sending, which would keep the campaign sending.
    onFailure: async ({ event, error, step }) => {
      // Any other error is our own, such as a database error with file paths; it stays in Inngest.
      const error_message = error.message.startsWith(RESEND) ? error.message.slice(RESEND.length) : "The email could not be sent";
      const { sendId, campaignId } = event.data.event.data as {
        sendId: string;
        campaignId: string;
      };
      // Conditional writes: a send already recorded as sent/failed stays as it is.
      // A failing run that lost the claim also moves a row the winner holds; the
      // winner's own write still decides the final status. One whose request was made
      // (sent_at) may have been mailed: "unknown", which no resume sends again.
      await step.run("mark-send-failed", async () => {
        await prismadb.crm_campaign_sends.updateMany({
          where: { id: sendId, status: "sending", sent_at: { not: null } },
          data: { status: "unknown", error_message },
        });
        await prismadb.crm_campaign_sends.updateMany({
          where: { id: sendId, status: { in: ["queued", "sending"] }, sent_at: null },
          data: { status: "failed", error_message },
        });
      });
      await step.run("mark-campaign-sent", () => markCampaignSentIfStep0Done(campaignId));
    },
  },
  async ({ event, step }) => {
    const { sendId, campaignId } = event.data as {
      sendId: string;
      campaignId: string;
    };

    const sendRecord = await step.run("load-send-record", async () => {
      return prismadb.crm_campaign_sends.findUnique({
        where: { id: sendId },
        include: {
          campaign: { select: { status: true, deletedAt: true, from_name: true, reply_to: true } },
          step: { include: { template: true } },
          target: true,
        },
      });
    });

    if (!sendRecord) return { skipped: true, reason: "send record not found" };
    const campaignReason = campaignSkipReason(sendRecord.campaign);
    if (campaignReason) return { skipped: true, reason: campaignReason };

    const skipReason = sendStepSkipReason(sendRecord);
    if (skipReason) {
      // Only a queued one: what became of any other stays recorded.
      await step.run("mark-send-skipped", () =>
        prismadb.crm_campaign_sends.updateMany({
          where: { id: sendId, status: "queued" },
          data: { status: "skipped" },
        })
      );
      // A skipped recipient may be the last one step 0 was waiting for.
      await step.run("mark-campaign-sent", () => markCampaignSentIfStep0Done(campaignId));
      return { skipped: true, reason: skipReason };
    }

    // Overlapping runs can all pass the checks above (a resume fans out every send
    // again). The claim lets one through; memoized, so a retry of that run
    // continues without claiming again.
    const claim = await step.run("claim-send", () => claimSend(sendRecord));
    if (claim.count === 0) {
      await step.run("mark-campaign-sent", () => markCampaignSentIfStep0Done(campaignId));
      return { skipped: true, reason: "claimed by another run" };
    }

    const unsubscribeUrl = buildUnsubscribeUrl(sendRecord.unsubscribe_token);

    const fromAddress = sendRecord.campaign.from_name
      ? `${sendRecord.campaign.from_name} <${process.env.RESEND_FROM_EMAIL}>`
      : process.env.RESEND_FROM_EMAIL!;

    const result = await step.run("send-email", async () => {
      // Checked on every attempt: a retry may come after the recipient opted out or was archived.
      if (await isWithheld(sendId)) return { withheld: true as const };
      // sent_at is set right before the request. With it, this is a retry of a request that
      // may have been accepted.
      const { sent_at: asked } = await prismadb.crm_campaign_sends.findUniqueOrThrow({ where: { id: sendId }, select: { sent_at: true } });
      const html = await renderCampaignEmail({
        contentHtml: resolveMergeTags(sendRecord.step.template.content_html, sendRecord.target, true),
        unsubscribeUrl,
      });
      const resend = await resendHelper();
      if (!asked) {
        const { count } = await prismadb.crm_campaign_sends.updateMany({
          where: { id: sendId, status: "sending" },
          data: { sent_at: new Date() },
        });
        if (count === 0) return { released: true as const }; // by a resume: the send is another run's
      }
      const answer = await resend.emails.send({
        from: fromAddress,
        to: sendRecord.email,
        subject: resolveMergeTags(sendRecord.step.subject, sendRecord.target),
        html,
        ...(sendRecord.campaign.reply_to ? { replyTo: sendRecord.campaign.reply_to } : {}),
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
        },
      }, {
        // A retry whose first attempt Resend accepted gets that response back, no
        // second mail. Resend keeps keys for 24 hours. Its docs do not say whether a
        // refused request keeps its key; we assume not, so a refused send is retried with it.
        idempotencyKey: `campaign-send/${sendId}`,
      });
      if (answer.error && (asked || !isRefusal(answer.error))) throw new Error(RESEND + answer.error.message);
      return answer;
    });
    if ("released" in result) return { skipped: true, reason: "claimed by another run" };

    await step.run("update-send-record", async () => {
      if ("withheld" in result) {
        // After an unanswered request it may have been mailed. One that failed before stays failed.
        await prismadb.crm_campaign_sends.updateMany({
          where: { id: sendId, status: "sending", sent_at: { not: null } },
          data: { status: "unknown" },
        });
        return prismadb.crm_campaign_sends.updateMany({
          where: { id: sendId, status: "sending", sent_at: null },
          data: { status: sendRecord.status === "failed" ? "failed" : "skipped" },
        });
      }
      if (result.error) {
        return prismadb.crm_campaign_sends.update({
          where: { id: sendId },
          data: { status: "failed", error_message: result.error.message, sent_at: null },
        });
      }
      return prismadb.crm_campaign_sends.update({
        where: { id: sendId },
        data: {
          status: "sent",
          resend_message_id: result.data?.id,
          sent_at: new Date(),
        },
      });
    });

    await step.run("mark-campaign-sent", () => markCampaignSentIfStep0Done(campaignId));

    if ("withheld" in result) return { skipped: true, reason: "recipient archived or opted out" };
    return { sent: !result.error };
  }
);
