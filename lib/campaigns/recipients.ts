import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { SENDABLE_STATUSES } from "@/lib/campaigns/recipient-filters";
import { hasUnsubscribed } from "@/lib/campaigns/suppressed-address";

// Who a campaign mails, in one place: the jobs that create and send its emails and the
// numbers shown (recipient-count.ts) use the SQL below.

/** FROM: the live targets in live target lists `l` that did not opt out. Add which lists. */
export const LIST_TARGETS = Prisma.sql`"crm_TargetLists" l
  JOIN "TargetsToTargetLists" m ON m."target_list_id" = l."id" AND l."deletedAt" IS NULL
  JOIN "crm_Targets" t ON t."id" = m."target_id" AND t."deletedAt" IS NULL AND NOT t."do_not_email" AND t."email" <> ''`;

/** FROM: sends `s` with their step `st` and target `t`. */
export const SENDS = Prisma.sql`"crm_campaign_sends" s
  JOIN "crm_campaign_steps" st ON st."id" = s."step_id"
  JOIN "crm_Targets" t ON t."id" = s."target_id"`;

const inCampaignList = (archived: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM "TargetsToTargetLists" m
  JOIN "CampaignToTargetLists" cl ON cl."target_list_id" = m."target_list_id" AND cl."campaign_id" = s."campaign_id"
  JOIN "crm_TargetLists" l ON l."id" = m."target_list_id"
  WHERE m."target_id" = s."target_id" AND l."deletedAt" ${archived})`;

/**
 * WHERE on SENDS: this send may not go out now. Its recipient opted out, or its target is
 * archived or left with only archived lists of the campaign. Taking a target off a list, or
 * a list off the campaign, does not stop emails that were already queued.
 */
export const WITHHELD = Prisma.sql`(s."unsubscribed_at" IS NOT NULL OR t."do_not_email" OR t."deletedAt" IS NOT NULL
  OR (NOT ${inCampaignList(Prisma.sql`IS NULL`)} AND ${inCampaignList(Prisma.sql`IS NOT NULL`)})
  OR ${hasUnsubscribed(Prisma.sql`s."email"`)})`;

type Recipient = { id: string; email: string };

/**
 * The targets of a campaign's first email, one per address. One whose address unsubscribed is
 * included: its send is withheld, so that a user's numbers do not tell (recipient-count.ts).
 */
export const listRecipients = (campaignId: string) =>
  prismadb.$queryRaw<Recipient[]>(Prisma.sql`
    SELECT DISTINCT ON (t."email") t."id", t."email"
    FROM "CampaignToTargetLists" cl, ${LIST_TARGETS}
    WHERE cl."target_list_id" = l."id" AND cl."campaign_id" = ${campaignId}::uuid
    ORDER BY t."email", t."id"`);

/** The targets of a follow-up: those whose first email landed and who may still be mailed. */
export const followUpRecipients = (step0Id: string, sendTo: string | null) =>
  prismadb.$queryRaw<Recipient[]>(Prisma.sql`
    SELECT t."id", s."email" FROM ${SENDS}
    WHERE s."step_id" = ${step0Id}::uuid AND s."status" IN ('sent', 'delivered') AND NOT ${WITHHELD}
      AND (${sendTo === "non_openers"}::boolean IS FALSE OR s."opened_at" IS NULL)`);

/**
 * Creates the sends of a step and returns all of them. An address gets one per step, so it
 * is left out when it has one already, unless that one was withheld.
 */
export async function createSends(campaignId: string, stepId: string, recipients: Recipient[]) {
  const existing = await prismadb.crm_campaign_sends.findMany({
    where: { step_id: stepId, status: { not: "skipped" } },
    select: { email: true },
  });
  const taken = new Set(existing.map((s) => s.email));
  await prismadb.crm_campaign_sends.createMany({
    data: recipients
      .filter((r) => !taken.has(r.email) && taken.add(r.email))
      .map((r) => ({
        campaign_id: campaignId,
        step_id: stepId,
        target_id: r.id,
        email: r.email,
        unsubscribe_token: randomUUID(),
      })),
    skipDuplicates: true,
  });
  return prismadb.crm_campaign_sends.findMany({ where: { step_id: stepId }, select: { id: true } });
}

/**
 * Claims a send for the calling run; count 0 when another run has it, and also when its address
 * got, or may have got, this step's email through another send: a withheld send can become
 * sendable again after a restore, next to the one created instead of it. The row locks make
 * sure that only one of them is claimed.
 */
export function claimSend({ id, step_id, email }: { id: string; step_id: string; email: string }) {
  return prismadb.$transaction(async (tx) => {
    const sends = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT "id", "status" FROM "crm_campaign_sends"
      WHERE "step_id" = ${step_id}::uuid AND "email" = ${email} ORDER BY "id" FOR UPDATE`;
    const duplicate = sends.some((s) => s.id !== id && !SENDABLE_STATUSES.includes(s.status));
    if (duplicate) {
      await tx.crm_campaign_sends.updateMany({ where: { id, status: "queued" }, data: { status: "skipped" } });
      return { count: 0 };
    }
    return tx.crm_campaign_sends.updateMany({
      where: { id, status: { in: SENDABLE_STATUSES } },
      data: { status: "sending", sent_at: null },
    });
  });
}

/** True when the send may not go out now. */
export async function isWithheld(sendId: string): Promise<boolean> {
  const rows = await prismadb.$queryRaw<unknown[]>(
    Prisma.sql`SELECT 1 FROM ${SENDS} WHERE s."id" = ${sendId}::uuid AND ${WITHHELD}`
  );
  return rows.length > 0;
}
