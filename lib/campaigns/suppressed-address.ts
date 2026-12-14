import { Prisma } from "@prisma/client";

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
