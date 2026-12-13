import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";

// The bare address: "Jane <Jane@Acme.com> " and "jane@acme.com" are one mailbox.
export const bareAddress = (email: Prisma.Sql) =>
  Prisma.sql`lower(regexp_replace(${email}, '^.*<|>.*$|[\\s\\u00a0]', '', 'g'))`;

/**
 * True when someone unsubscribed from a campaign email sent to this address,
 * whichever target row carries it now. The send keeps the address it was mailed
 * to. A target's do_not_email does not count here: it belongs to the row, whose
 * email can change, and sendStepSkipReason honours it for that row.
 */
export async function isSuppressedAddress(email: string): Promise<boolean> {
  const [{ suppressed }] = await prismadb.$queryRaw<{ suppressed: boolean }[]>(Prisma.sql`
    SELECT EXISTS (
      SELECT 1 FROM "crm_campaign_sends"
      WHERE "unsubscribed_at" IS NOT NULL
        AND ${bareAddress(Prisma.sql`"email"`)} = ${bareAddress(Prisma.sql`${email}::text`)}
    ) AS suppressed`);
  return suppressed;
}
