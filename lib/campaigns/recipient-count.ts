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

// The targets a send to list `l` would mail now, as SQL. An address that unsubscribed is left out
// only for a manager or admin, who can send. A user would learn from the number that an address
// unsubscribed (see isSuppressedAddress), so his count includes it.
const recipientsOfLists = (user: AuthzUser) => Prisma.sql`
  "crm_TargetLists" l
  JOIN "TargetsToTargetLists" m ON m."target_list_id" = l."id" AND l."deletedAt" IS NULL
  JOIN "crm_Targets" t ON t."id" = m."target_id" AND t."deletedAt" IS NULL AND NOT t."do_not_email" AND t."email" <> ''
    AND (NOT ${isManagerOrAdmin(user)}::boolean OR ${bareAddress(Prisma.sql`t."email"`)} NOT IN (
      SELECT ${bareAddress(Prisma.sql`"email"`)} FROM "crm_campaign_sends" WHERE "unsubscribed_at" IS NOT NULL
    ))`;

/** How many addresses a send to these lists would mail now. */
export async function countListRecipients(user: AuthzUser, listIds: string[]): Promise<number> {
  const [{ recipients }] = await prismadb.$queryRaw<{ recipients: number }[]>(Prisma.sql`
    SELECT count(DISTINCT t."email")::int AS recipients
    FROM ${recipientsOfLists(user)}
    WHERE l."id" = ANY(${listIds}::uuid[])`);
  return recipients;
}

/**
 * The recipients of each campaign: its sends (countedSendsWhere, as SQL) plus, until its first
 * email is under way, the recipients it has no send for yet. One query, however many campaigns.
 */
export async function countCampaignRecipients(user: AuthzUser, campaignIds: string[]): Promise<Map<string, number>> {
  const inCampaignList = (archived: Prisma.Sql) => Prisma.sql`EXISTS (
    SELECT 1 FROM "TargetsToTargetLists" m
    JOIN "CampaignToTargetLists" cl ON cl."target_list_id" = m."target_list_id" AND cl."campaign_id" = s."campaign_id"
    JOIN "crm_TargetLists" l ON l."id" = m."target_list_id"
    WHERE m."target_id" = s."target_id" AND l."deletedAt" ${archived})`;
  const rows = await prismadb.$queryRaw<{ id: string; recipients: number }[]>(Prisma.sql`
    WITH counted AS (
      SELECT s."campaign_id", s."email", st."order"
      FROM "crm_campaign_sends" s
      JOIN "crm_campaign_steps" st ON st."id" = s."step_id"
      JOIN "crm_Targets" t ON t."id" = s."target_id"
      WHERE s."campaign_id" = ANY(${campaignIds}::uuid[])
        AND s."status" <> 'skipped'
        AND NOT (s."status" = 'queued' AND (
          s."unsubscribed_at" IS NOT NULL OR t."do_not_email" OR t."deletedAt" IS NOT NULL
          OR (NOT ${inCampaignList(Prisma.sql`IS NULL`)} AND ${inCampaignList(Prisma.sql`IS NOT NULL`)})
        ))
    ), sends AS (
      SELECT "campaign_id", count(*) AS n FROM counted GROUP BY "campaign_id"
    ), planned AS (
      SELECT cl."campaign_id", count(DISTINCT t."email") AS n
      FROM "CampaignToTargetLists" cl, ${recipientsOfLists(user)}
      WHERE cl."target_list_id" = l."id" AND cl."campaign_id" = ANY(${campaignIds}::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM counted c WHERE c."campaign_id" = cl."campaign_id" AND c."order" = 0 AND c."email" = t."email"
        )
      GROUP BY cl."campaign_id"
    )
    SELECT c."id", (coalesce(sends.n, 0) + CASE
      WHEN c."status" IN ('draft', 'scheduled', 'paused') OR (c."status" = 'sending' AND sends.n IS NULL) THEN coalesce(planned.n, 0)
      ELSE 0 END)::int AS recipients
    FROM "crm_campaigns" c
    LEFT JOIN sends ON sends."campaign_id" = c."id"
    LEFT JOIN planned ON planned."campaign_id" = c."id"
    WHERE c."id" = ANY(${campaignIds}::uuid[])`);
  return new Map(rows.map((r) => [r.id, r.recipients]));
}
