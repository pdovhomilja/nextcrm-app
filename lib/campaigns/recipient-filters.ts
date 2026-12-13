import { Prisma } from "@prisma/client";

// Targets in a list of this campaign that is not archived.
export const inLiveListOf = (campaignId: string) =>
  ({
    some: { target_list: { deletedAt: null, campaign_lists: { some: { campaign_id: campaignId } } } },
  }) satisfies Prisma.TargetsToTargetListsListRelationFilter;

// A target a campaign may still mail after its send was created: not archived, and
// not left with only archived lists of the campaign. Taking a target off a list, or
// a list off the campaign, does not stop emails that were already queued.
export function reachableTargetWhere(campaignId: string) {
  return {
    deletedAt: null,
    OR: [
      { target_lists: inLiveListOf(campaignId) },
      {
        target_lists: {
          none: { target_list: { deletedAt: { not: null }, campaign_lists: { some: { campaign_id: campaignId } } } },
        },
      },
    ],
  } satisfies Prisma.crm_TargetsWhereInput;
}

// Join only live targets that have not globally opted out of email.
export function subscribedTargetsInclude() {
  return {
    targets: {
      where: { target: { do_not_email: false, deletedAt: null } },
      include: { target: { select: { id: true, email: true } } },
    },
  } satisfies Prisma.crm_TargetListsInclude;
}

// Shared by campaign process-follow-up "filter-recipients":
// a follow-up goes only to recipients whose step-0 send landed,
// who did not unsubscribe, and whose target is not globally suppressed. Archived
// targets and lists are left out by liveRecipients.
export function eligibleFollowUpSendsWhere(step0Id: string, sendTo: string | null) {
  return {
    step_id: step0Id,
    status: { in: ["sent", "delivered"] },
    unsubscribed_at: null,
    target: { do_not_email: false },
    ...(sendTo === "non_openers" ? { opened_at: null } : {}),
  } satisfies Prisma.crm_campaign_sendsWhereInput;
}

// "skipped": withheld when it was due (recipient archived or opted out), never mailed.
export const SENDABLE_STATUSES = ["queued", "failed", "skipped"];

// First check in campaign send-step, on the send and its own target. The last
// one before Resend is isSuppressedAddress, which looks at the address.
// Returns a skip reason, or null when the send may proceed.
export function sendStepSkipReason(sendRecord: {
  status: string;
  unsubscribed_at: Date | string | null;
  target?: { do_not_email: boolean } | null;
}): string | null {
  // Only SENDABLE_STATUSES may go out: not sent yet, did not go out, or withheld; a resume
  // fans out every send again, so anything else would be a duplicate, including
  // sending (claimed by another run, mail in flight).
  if (!SENDABLE_STATUSES.includes(sendRecord.status)) {
    return `already ${sendRecord.status}`;
  }
  if (sendRecord.unsubscribed_at) return "recipient unsubscribed";
  if (sendRecord.target?.do_not_email) return "recipient globally suppressed";
  return null;
}
