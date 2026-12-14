import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { isManagerOrAdmin } from "@/lib/authz/roles";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import type { AuthzUser } from "@/lib/authz/session";
import { LIST_TARGETS, SENDS, WITHHELD } from "@/lib/campaigns/recipients";
import { hasUnsubscribed } from "@/lib/campaigns/suppressed-address";

// What the app, the reports and MCP show about a campaign's recipients, with the rules of the
// send (recipients.ts). Only managers and admins, who can send, see that an email was withheld.
// For everyone else "skipped" reads "failed", and the emails and people behind it stay in the
// numbers: otherwise he could tell that an address unsubscribed from another user's campaign.

/** SELECT: the sends to show. Managers and admins get those that went out or still will. */
const shownSends = (seesOptOuts: boolean, campaignIds: string[]) => Prisma.sql`
  SELECT s."id", s."campaign_id", s."email", st."order" FROM ${SENDS}
  WHERE s."campaign_id" = ANY(${campaignIds}::uuid[])
    ${seesOptOuts ? Prisma.sql`AND s."status" <> 'skipped' AND NOT (s."status" = 'queued' AND ${WITHHELD})` : Prisma.empty}`;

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
      SELECT "campaign_id", count(DISTINCT "email") AS n FROM shown WHERE "order" = 0 GROUP BY "campaign_id"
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
    if (c.status !== "no_recipients") return { ...c, recipients };
    // Its sends were all withheld: "sent" for who does not see that.
    if (!seesOptOuts && recipients > 0) return { ...c, recipients, status: "sent" };
    return { ...c, recipients, sent_at: null };
  });
}

/** Campaigns whose status, as the user sees it (campaignsSeenBy), is this one. */
export function campaignStatusWhere(seesOptOuts: boolean, status: string): Prisma.crm_campaignsWhereInput {
  if (seesOptOuts) return { status };
  if (status === "sent") return { OR: [{ status }, { status: "no_recipients", sends: { some: {} } }] };
  if (status === "no_recipients") return { status, sends: { none: {} } };
  return { status };
}

/** The sends of a campaign that the user may see, as he may see them. */
export async function sendsSeenBy<S extends { id: string; status: string }>(user: AuthzUser, campaignId: string, sends: S[]): Promise<S[]> {
  if (!isManagerOrAdmin(user)) return sends.map((s) => (s.status === "skipped" ? { ...s, status: "failed" } : s));
  const shown = await prismadb.$queryRaw<{ id: string }[]>(shownSends(true, [campaignId]));
  const ids = new Set(shown.map((s) => s.id));
  return sends.filter((s) => ids.has(s.id));
}

/** For reports: how many sends each campaign shows. */
export async function countShownSends(scope: ReportScope, campaignIds: string[]): Promise<Map<string, number>> {
  const rows = await prismadb.$queryRaw<{ id: string; sends: number }[]>(Prisma.sql`
    SELECT "campaign_id" AS id, count(*)::int AS sends
    FROM (${shownSends(scope.seesOptOuts, campaignIds)}) shown GROUP BY "campaign_id"`);
  return new Map(rows.map((r) => [r.id, r.sends]));
}
