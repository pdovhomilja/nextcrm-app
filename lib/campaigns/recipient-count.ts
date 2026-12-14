import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { isManagerOrAdmin } from "@/lib/authz/roles";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import type { AuthzUser } from "@/lib/authz/session";
import { CAMPAIGN_NOT_DELETED } from "@/lib/authz/scopes/campaign-not-deleted";
import { LIST_TARGETS, SENDS, WITHHELD } from "@/lib/campaigns/recipients";
import { hasUnsubscribed } from "@/lib/campaigns/suppressed-address";

// What the app, the reports and MCP show about a campaign's recipients, with the rules of the
// send (recipients.ts). An address that unsubscribed from any campaign gets no other one; only
// managers and admins, who can send, are shown that. Everyone else gets the same numbers,
// statuses and rows as if the address had been mailed ("processed" for every email that is
// finished), because any difference would tell him that the address unsubscribed.

/** SELECT: the sends to show. */
const shownSends = (seesOptOuts: boolean, campaignIds: string[]) =>
  seesOptOuts
    ? // Those that went out or still will.
      Prisma.sql`
        SELECT s."id", s."campaign_id", s."email", st."order" FROM ${SENDS}
        WHERE s."campaign_id" = ANY(${campaignIds}::uuid[]) AND s."status" <> 'skipped' AND NOT (s."status" = 'queued' AND ${WITHHELD})`
    : // The first email to each address, whatever became of it. A follow-up would tell: it goes
      // only to those who got the first one.
      Prisma.sql`
        SELECT DISTINCT ON (s."step_id", s."email") s."id", s."campaign_id", s."email", st."order" FROM ${SENDS}
        WHERE s."campaign_id" = ANY(${campaignIds}::uuid[]) AND st."order" = 0
        ORDER BY s."step_id", s."email", s."status" = 'skipped'`;

const mayBeMailed = (seesOptOuts: boolean) =>
  seesOptOuts ? Prisma.sql`NOT ${hasUnsubscribed(Prisma.sql`t."email"`)}` : Prisma.sql`TRUE`;

/** How many addresses a send to these lists would mail now. */
export async function countListRecipients(user: AuthzUser, listIds: string[]): Promise<number> {
  const [{ recipients }] = await prismadb.$queryRaw<{ recipients: number }[]>(Prisma.sql`
    SELECT count(DISTINCT t."email")::int AS recipients
    FROM ${LIST_TARGETS}
    WHERE l."id" = ANY(${listIds}::uuid[]) AND ${mayBeMailed(isManagerOrAdmin(user))}`);
  return recipients;
}

/**
 * The recipients of each campaign: the addresses of its first email plus, until that is under
 * way, those it has no send for yet (see createSends). One query, however many campaigns.
 */
async function countRecipients(seesOptOuts: boolean, campaignIds: string[]): Promise<Map<string, number>> {
  const rows = await prismadb.$queryRaw<{ id: string; recipients: number }[]>(Prisma.sql`
    WITH shown AS (${shownSends(seesOptOuts, campaignIds)}), sends AS (
      SELECT "campaign_id", count(*) AS n FROM shown WHERE "order" = 0 GROUP BY "campaign_id"
    ), planned AS (
      SELECT cl."campaign_id", count(DISTINCT t."email") AS n
      FROM "CampaignToTargetLists" cl, ${LIST_TARGETS}
      WHERE cl."target_list_id" = l."id" AND cl."campaign_id" = ANY(${campaignIds}::uuid[]) AND ${mayBeMailed(seesOptOuts)}
        AND NOT EXISTS (
          SELECT 1 FROM "crm_campaign_sends" s JOIN "crm_campaign_steps" st ON st."id" = s."step_id" AND st."order" = 0
          WHERE s."campaign_id" = cl."campaign_id" AND s."email" = t."email"
            AND (s."status" <> 'skipped' OR NOT ${seesOptOuts}::boolean)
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

/** These campaigns as the user may see them, each with its number of recipients. */
export async function campaignsSeenBy<C extends { id: string; status: string | null; sent_at: Date | null }>(
  user: AuthzUser,
  campaigns: C[]
): Promise<Array<C & { recipients: number }>> {
  if (campaigns.length === 0) return [];
  const seesOptOuts = isManagerOrAdmin(user);
  const counts = await countRecipients(seesOptOuts, campaigns.map((c) => c.id));
  return campaigns.map((c) => {
    const recipients = counts.get(c.id) ?? 0;
    if (seesOptOuts) return { ...c, recipients };
    // "no_recipients" has no sent_at, and he would see recipients: for him both are "sent".
    const status = c.status === "no_recipients" && recipients > 0 ? "sent" : c.status;
    return { ...c, recipients, status, sent_at: null };
  });
}

/** Campaigns whose status, as the user sees it (campaignsSeenBy), is this one. */
export function campaignStatusWhere(seesOptOuts: boolean, status: string): Prisma.crm_campaignsWhereInput {
  if (seesOptOuts) return { status };
  if (status === "sent") return { OR: [{ status }, { status: "no_recipients", sends: { some: {} } }] };
  if (status === "no_recipients") return { status, sends: { none: {} } };
  return { status };
}

const FINISHED = ["sent", "delivered", "skipped", "unknown"];

/** The sends of a campaign that the user may see, as he may see them. */
export async function sendsSeenBy<
  S extends { id: string; email: string; status: string; sent_at: Date | null; unsubscribed_at: Date | null },
>(user: AuthzUser, campaignId: string, sends: S[]): Promise<S[]> {
  const seesOptOuts = isManagerOrAdmin(user);
  const rows = await prismadb.$queryRaw<{ id: string }[]>(shownSends(seesOptOuts, [campaignId]));
  const ids = new Set(rows.map((r) => r.id));
  const shown = sends.filter((s) => ids.has(s.id));
  if (seesOptOuts) return shown;
  return shown
    .map((s) => ({ ...s, status: FINISHED.includes(s.status) ? "processed" : s.status, sent_at: null, unsubscribed_at: null }))
    .sort((a, b) => a.email.localeCompare(b.email));
}

/** For reports: how many sends each campaign shows. */
export async function countShownSends(scope: ReportScope, campaignIds: string[]): Promise<Map<string, number>> {
  const rows = await prismadb.$queryRaw<{ id: string; sends: number }[]>(Prisma.sql`
    SELECT "campaign_id" AS id, count(*)::int AS sends
    FROM (${shownSends(scope.seesOptOuts, campaignIds)}) shown GROUP BY "campaign_id"`);
  return new Map(rows.map((r) => [r.id, r.sends]));
}

/**
 * For reports: the sends of a period, by when each went out. Without the right to see opt-outs
 * they are the first emails of the campaigns of that period, withheld ones included.
 */
export function sendsInPeriodWhere(scope: ReportScope, dateFrom: Date, dateTo: Date): Prisma.crm_campaign_sendsWhereInput {
  const period = { gte: dateFrom, lte: dateTo };
  if (scope.seesOptOuts) return { sent_at: period, campaign: { AND: [scope.campaign, CAMPAIGN_NOT_DELETED] } };
  return {
    step: { order: 0 },
    status: { notIn: ["queued", "sending", "failed"] },
    campaign: { AND: [scope.campaign, CAMPAIGN_NOT_DELETED, { scheduled_at: period }] },
  };
}
