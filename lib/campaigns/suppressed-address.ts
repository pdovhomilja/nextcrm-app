import { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";

// The bare address: "Jane <Jane@Acme.com> " and "jane@acme.com" are one mailbox.
const bareAddress = (email: Prisma.Sql) =>
  Prisma.sql`lower(regexp_replace(${email}, '^.*<|>.*$|[\\s\\u00a0]', '', 'g'))`;

/**
 * True when this address may get no campaign email, whichever target row carries
 * it: a target with the address is flagged do_not_email (deleted targets count),
 * or someone unsubscribed from a campaign email sent to it. The send keeps the
 * address it was mailed to, so that record outlives a change of the target's email.
 */
export async function isSuppressedAddress(email: string): Promise<boolean> {
  const address = bareAddress(Prisma.sql`${email}::text`);
  const [{ suppressed }] = await prismadb.$queryRaw<{ suppressed: boolean }[]>(Prisma.sql`
    SELECT EXISTS (
      SELECT 1 FROM "crm_Targets"
      WHERE "do_not_email" AND ${bareAddress(Prisma.sql`"email"`)} = ${address}
    ) OR EXISTS (
      SELECT 1 FROM "crm_campaign_sends"
      WHERE "unsubscribed_at" IS NOT NULL AND ${bareAddress(Prisma.sql`"email"`)} = ${address}
    ) AS suppressed`);
  return suppressed;
}
