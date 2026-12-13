import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { isManagerOrAdmin } from "@/lib/authz/roles";
import type { AuthzUser } from "@/lib/authz/session";
import { reachableTargetWhere } from "@/lib/campaigns/recipient-filters";
import { bareAddress } from "@/lib/campaigns/suppressed-address";

// How many people a campaign mails, for every place that shows it. The rules are those of
// the send (recipients.ts, isSuppressedAddress), so the number shown is the number mailed.

// A send withheld when it was due is not a recipient. For `_count` and other plain filters.
export const NOT_SKIPPED = { status: { not: "skipped" } } satisfies Prisma.crm_campaign_sendsWhereInput;

// The sends of a campaign that went out or still will: without the withheld ones and the
// queued ones that would be withheld now.
export const countedSendsWhere = (campaignId: string) =>
  ({
    campaign_id: campaignId,
    ...NOT_SKIPPED,
    NOT: {
      status: "queued",
      OR: [
        { unsubscribed_at: { not: null } },
        { target: { do_not_email: true } },
        { target: { NOT: reachableTargetWhere(campaignId) } },
      ],
    },
  }) satisfies Prisma.crm_campaign_sendsWhereInput;

/**
 * The addresses a send to these lists would mail now, without those in `except`.
 * An address that unsubscribed is left out only for a manager or admin, who can send. A user would
 * learn from the number that an address unsubscribed (see isSuppressedAddress), so his count has it.
 */
export async function countListRecipients(user: AuthzUser, listIds: string[], except: string[] = []): Promise<number> {
  if (listIds.length === 0) return 0;
  const [{ recipients }] = await prismadb.$queryRaw<{ recipients: number }[]>(Prisma.sql`
    SELECT count(DISTINCT t."email")::int AS recipients
    FROM "TargetsToTargetLists" m
    JOIN "crm_TargetLists" l ON l."id" = m."target_list_id" AND l."deletedAt" IS NULL
    JOIN "crm_Targets" t ON t."id" = m."target_id" AND t."deletedAt" IS NULL AND NOT t."do_not_email"
    WHERE l."id" = ANY(${listIds}::uuid[])
      AND t."email" <> ''
      AND t."email" <> ALL(${except}::text[])
      AND (NOT ${isManagerOrAdmin(user)}::boolean OR ${bareAddress(Prisma.sql`t."email"`)} NOT IN (
        SELECT ${bareAddress(Prisma.sql`"email"`)} FROM "crm_campaign_sends" WHERE "unsubscribed_at" IS NOT NULL
      ))`);
  return recipients;
}

/** The campaign's sends plus, until its first email is under way, the recipients it has no send for yet. */
export async function countCampaignRecipients(user: AuthzUser, campaign: { id: string; status: string | null }): Promise<number> {
  const counted = countedSendsWhere(campaign.id);
  const sends = await prismadb.crm_campaign_sends.count({ where: counted });
  const pending = ["draft", "scheduled", "paused"].includes(campaign.status ?? "") || (campaign.status === "sending" && sends === 0);
  if (!pending) return sends;
  const [lists, first] = await Promise.all([
    prismadb.campaignToTargetLists.findMany({ where: { campaign_id: campaign.id }, select: { target_list_id: true } }),
    prismadb.crm_campaign_sends.findMany({ where: { ...counted, step: { order: 0 } }, select: { email: true } }),
  ]);
  return sends + (await countListRecipients(user, lists.map((l) => l.target_list_id), first.map((s) => s.email)));
}
