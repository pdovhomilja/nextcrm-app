import type { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { isManagerOrAdmin } from "@/lib/authz/roles";
import type { AuthzUser } from "@/lib/authz/session";
import { WAITING_SENDS } from "@/lib/campaigns/mark-campaign-sent";
import { campaignStatusWhere } from "@/lib/campaigns/recipient-count";

// Scheduling and sending need a manager or admin, so scheduling is the
// approval step. From then until its last follow-up is out, only a manager or
// admin may change what it sends: the campaign, its steps, the templates it
// uses, its target lists, the target fields a send reads and whether an archived
// target comes back. One entry per
// locked status.
export const LOCKED_CAMPAIGN_STATUSES = [
  "scheduled",
  "sending",
  "paused",
] as const satisfies readonly string[];

// What a send reads from a target: the address and the merge tags
// (lib/campaigns/merge-tags.ts).
const SENT_TARGET_FIELDS = ["email", "first_name", "last_name", "company", "position"] as const;
export const CAMPAIGN_LOCKED_MESSAGE =
  "Used by a campaign that is scheduled, sending or paused, or still has follow-ups to send: only a manager or admin can change it";

export class CampaignLockedError extends Error {
  constructor() {
    super(CAMPAIGN_LOCKED_MESSAGE);
    this.name = "CampaignLockedError";
  }
}

// "sent" only means that the first email is out. A follow-up is still to come when it was
// dispatched and has not run (follow-up-dates.ts), or has sends that wait. A campaign whose
// emails were all withheld is locked like a sent one, since that is what a user sees.
const FOLLOW_UPS_TO_SEND: Prisma.crm_campaignsWhereInput = {
  AND: [
    campaignStatusWhere(false, "sent"),
    {
      OR: [
        { steps: { some: { order: { gt: 0 }, scheduled_at: { not: null }, sent_at: null } } },
        { sends: { some: WAITING_SENDS } },
      ],
    },
  ],
};

async function assertNoLockedCampaign(user: AuthzUser, where: Prisma.crm_campaignsWhereInput) {
  if (isManagerOrAdmin(user)) return;
  const locked = await prismadb.crm_campaigns.count({
    where: {
      deletedAt: null,
      AND: [where, { OR: [{ status: { in: [...LOCKED_CAMPAIGN_STATUSES] } }, FOLLOW_UPS_TO_SEND] }],
    },
  });
  if (locked > 0) throw new CampaignLockedError();
}

export const assertCampaignEditable = (user: AuthzUser, campaignId: string) =>
  assertNoLockedCampaign(user, { id: campaignId });

export const assertTemplateEditable = (user: AuthzUser, templateId: string) =>
  assertNoLockedCampaign(user, { OR: [{ template_id: templateId }, { steps: { some: { template_id: templateId } } }] });

export const assertTargetListEditable = (user: AuthzUser, targetListId: string) =>
  assertNoLockedCampaign(user, { target_lists: { some: { target_list_id: targetListId } } });

// Also by its sends: a target taken off the list still gets its queued emails and follow-ups.
const usesTarget = (targetId: string): Prisma.crm_campaignsWhereInput => ({
  OR: [
    { target_lists: { some: { target_list: { targets: { some: { target_id: targetId } } } } } },
    { sends: { some: { target_id: targetId } } },
  ],
});

// Restoring a target adds a recipient to every campaign that uses a list it is in.
export const assertTargetRestorable = (user: AuthzUser, targetId: string) =>
  assertNoLockedCampaign(user, usesTarget(targetId));

// A change to a field a send reads, on a target in a list of a locked campaign.
// Fields resent with their stored value are not a change.
export async function assertTargetEditable(user: AuthzUser, targetId: string, changes: Record<string, unknown>) {
  if (isManagerOrAdmin(user)) return;
  const current = await prismadb.crm_Targets.findUnique({
    where: { id: targetId },
    select: { email: true, first_name: true, last_name: true, company: true, position: true },
  });
  if (!current) return;
  const touched = SENT_TARGET_FIELDS.some((f) => changes[f] !== undefined && changes[f] !== current[f]);
  if (!touched) return;
  await assertNoLockedCampaign(user, usesTarget(targetId));
}
