import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";

// The bare address: "Jane <Jane@Acme.com> " and "jane@acme.com" are one mailbox.
export const bareAddress = (email: Prisma.Sql) =>
  Prisma.sql`lower(regexp_replace(${email}, '^.*<|>.*$|[\\s\\u00a0]', '', 'g'))`;

/**
 * SQL: someone unsubscribed from a campaign email sent to this address, whichever
 * target row carries it now. A target's do_not_email does not count here: it belongs
 * to the row, whose email can change, and is checked for that row.
 */
export const hasUnsubscribed = (email: Prisma.Sql) =>
  Prisma.sql`${bareAddress(email)} IN (
    SELECT ${bareAddress(Prisma.sql`u."email"`)} FROM "crm_campaign_sends" u WHERE u."unsubscribed_at" IS NOT NULL)`;

/** The recipient of this send unsubscribed or reported it as spam: no campaign mails the address again. */
export async function optOut(send: { id: string; target_id: string; email: string; unsubscribed_at: Date | null }) {
  if (!send.unsubscribed_at) {
    await prismadb.crm_campaign_sends.update({
      where: { id: send.id },
      data: { unsubscribed_at: new Date() },
    });
  }

  // Global suppression: never email this address again, from any campaign.
  // Best-effort: unsubscribed_at already stops every email to the address, and the
  // unsubscribe page must not fail just because this second write did.
  try {
    await prismadb.crm_Targets.updateMany({
      where: {
        do_not_email: false,
        OR: [
          { id: send.target_id },
          // Not "equals": with mode insensitive it is an ILIKE, where _ and % are wildcards.
          { email: { in: [send.email], mode: "insensitive" } },
        ],
      },
      data: { do_not_email: true, do_not_email_at: new Date() },
    });
  } catch (error) {
    console.error("[opt-out] global suppression failed:", error);
  }
}
