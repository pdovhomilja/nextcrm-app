import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { AgentEnrichmentStrategy } from "@/lib/enrichment/strategies/agent-enrichment-strategy";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";
import { CONTACT_RUN_LIMIT, REASONS, stillRunning } from "@/lib/enrichment/runs";
import { getApiKey } from "@/lib/api-keys";
import type { EnrichmentField } from "@/lib/enrichment/types";
import type { StoredEnrichmentResult } from "@/lib/enrichment/types/stored-result";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Exported for unit testing.
 * Returns true if a contact was successfully enriched within the last 7 days.
 */
export function shouldSkipBulkEnrichment(lastCompletedAt: Date | null): boolean {
  if (!lastCompletedAt) return false;
  return Date.now() - lastCompletedAt.getTime() < SEVEN_DAYS_MS;
}


const contactFieldMap = {
  position: "position",
  website: "website",
  social_linkedin: "social_linkedin",
  social_twitter: "social_twitter",
  social_facebook: "social_facebook",
  social_instagram: "social_instagram",
  description: "description",
  office_phone: "office_phone",
  mobile_phone: "mobile_phone",
} as const;

const markFailed = (enrichmentId: string) =>
  prismadb.crm_Contact_Enrichment.updateMany({
    where: { id: enrichmentId, status: { in: ["PENDING", "RUNNING"] } },
    data: { status: "FAILED", error: REASONS.searchFailed },
  });

export const enrichContact = inngest.createFunction(
  {
    id: "enrich-contact",
    name: "Enrich Contact",
    triggers: [{ event: "enrich/contact.run" }],
    ...CONTACT_RUN_LIMIT,
    retries: 3,
    onFailure: async ({ event }) => {
      await markFailed((event.data.event.data as { enrichmentId: string }).enrichmentId);
    },
  },
  async ({ event, step }) => {
    const { contactId, enrichmentId, fields, triggeredBy } = event.data as {
      contactId: string;
      enrichmentId: string;
      fields: EnrichmentField[];
      triggeredBy?: string;
    };
    const end = async (status: "SKIPPED" | "FAILED", error: string) => {
      await prismadb.crm_Contact_Enrichment.update({ where: { id: enrichmentId }, data: { status, error } });
      return null;
    };

    // The run may have waited for hours.
    const contact = await step.run("prepare", async () => {
      const user = triggeredBy && (await prismadb.users.findFirst({ where: { id: triggeredBy, userStatus: "ACTIVE" }, select: { id: true } }));
      if (!user) return end("SKIPPED", REASONS.userInactive);

      if (!(await getApiKey("FIRECRAWL", triggeredBy)) || !(await getApiKey("OPENAI", triggeredBy))) {
        return end("FAILED", REASONS.noContactKeys);
      }

      // The lock on the contact lets only one of two runs through when both get their turn at once, as for targets.
      const start = await prismadb.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "crm_Contacts" WHERE id = ${contactId}::uuid FOR UPDATE`;
        const contact = await tx.crm_Contacts.findFirst({
          where: { id: contactId, deletedAt: null },
          select: {
            email: true,
            position: true,
            website: true,
            social_linkedin: true,
            social_twitter: true,
            social_facebook: true,
            social_instagram: true,
            description: true,
            office_phone: true,
            mobile_phone: true,
          },
        });
        if (!contact?.email) return contact ? REASONS.contactNoEmail : REASONS.contactArchived;

        if (await tx.crm_Contact_Enrichment.findFirst({ where: { contactId, id: { not: enrichmentId }, ...stillRunning() }, select: { id: true } })) {
          return REASONS.alreadyRunning;
        }
        // 7-day dedup check
        const recentEnrichment = await tx.crm_Contact_Enrichment.findFirst({
          where: {
            contactId,
            status: "COMPLETED",
            createdAt: { gte: new Date(Date.now() - SEVEN_DAYS_MS) },
          },
          select: { createdAt: true },
        });
        if (shouldSkipBulkEnrichment(recentEnrichment?.createdAt ?? null)) return REASONS.enrichedRecently;

        await tx.crm_Contact_Enrichment.update({ where: { id: enrichmentId }, data: { status: "RUNNING" } });
        return contact;
      });
      return typeof start === "string" ? end("SKIPPED", start) : start;
    });
    if (!contact) return { enriched: false };

    // A step of its own: it is paid, so a failed save must not repeat it. Inngest stores what it returns; no keys in there.
    const found = await step.run("search", async () => {
      const strategy = new AgentEnrichmentStrategy((await getApiKey("OPENAI", triggeredBy))!, (await getApiKey("FIRECRAWL", triggeredBy))!);
      const { status, error, enrichments } = await strategy.enrichRow({ email: contact.email! }, fields, "email");
      return { status, error, enrichments } as StoredEnrichmentResult;
    });

    return step.run("save", async () => {
      // The strategy reports an error instead of throwing it. Not tried again here: each attempt is paid.
      if (found.status === "error") {
        console.error("[enrich-contact]", found.error);
        await markFailed(enrichmentId);
        return { enriched: false };
      }
      if (!(await prismadb.crm_Contacts.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true } }))) {
        await end("SKIPPED", REASONS.contactArchived);
        return { enriched: false };
      }

      for (const [fieldName, { value }] of Object.entries(found.enrichments)) {
        const column = contactFieldMap[fieldName as keyof typeof contactFieldMap];
        if (!column || !value || !isFieldEmpty(contact[column])) continue;
        // Written only while the field still holds the empty value read before the search: somebody may have typed one in since.
        await prismadb.crm_Contacts.updateMany({
          where: { id: contactId, deletedAt: null, [column]: contact[column] },
          data: { [column]: String(value) },
        });
      }

      await prismadb.crm_Contact_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "COMPLETED", result: found as object, error: null },
      });
      return { enriched: true };
    });
  }
);

/** `onFailure` does not run for a run cancelled in Inngest. */
export const enrichContactCancelled = inngest.createFunction(
  {
    id: "enrich-contact-cancelled",
    name: "Enrich Contact Cancelled",
    triggers: [{ event: "inngest/function.cancelled", if: `event.data.function_id == "${inngest.id}-enrich-contact"` }],
  },
  async ({ event }) => {
    await markFailed(event.data.event.data.enrichmentId);
  }
);
