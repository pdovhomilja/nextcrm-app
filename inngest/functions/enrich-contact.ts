import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { AgentEnrichmentStrategy } from "@/lib/enrichment/strategies/agent-enrichment-strategy";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";
import { PAID_RUN_LIMIT, SEARCH_FAILED, USER_INACTIVE } from "@/lib/enrichment/runs";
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
    data: { status: "FAILED", error: SEARCH_FAILED },
  });

export const enrichContact = inngest.createFunction(
  {
    id: "enrich-contact",
    name: "Enrich Contact",
    triggers: [{ event: "enrich/contact.run" }],
    ...PAID_RUN_LIMIT,
    retries: 3,
    onFailure: async ({ event }) => {
      await markFailed((event.data.event.data as { enrichmentId: string }).enrichmentId);
    },
  },
  async ({ event }) => {
    const { contactId, enrichmentId, fields, triggeredBy } = event.data as {
      contactId: string;
      enrichmentId: string;
      fields: EnrichmentField[];
      triggeredBy?: string;
    };

    // The run may have waited for hours.
    const user = triggeredBy && (await prismadb.users.findFirst({ where: { id: triggeredBy, userStatus: "ACTIVE" }, select: { id: true } }));
    if (!user) {
      await prismadb.crm_Contact_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "SKIPPED", error: USER_INACTIVE },
      });
      return { skipped: "user inactive" };
    }

    const firecrawlApiKey = await getApiKey("FIRECRAWL", triggeredBy);
    const openaiApiKey = await getApiKey("OPENAI", triggeredBy);

    if (!firecrawlApiKey || !openaiApiKey) {
      await prismadb.crm_Contact_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "FAILED", error: "NO_API_KEY: configure keys in admin or profile settings" },
      });
      return;
    }

    // Mark as running
    await prismadb.crm_Contact_Enrichment.update({
      where: { id: enrichmentId },
      data: { status: "RUNNING" },
    });

    // Fetch contact
    const contact = await prismadb.crm_Contacts.findFirst({
      where: { id: contactId, deletedAt: null },
      select: {
        id: true,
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

    if (!contact?.email) {
      const reason = contact ? "No email on contact" : "Contact was archived";
      await prismadb.crm_Contact_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "SKIPPED", error: reason },
      });
      return { skipped: reason };
    }

    // 7-day dedup check
    const recentEnrichment = await prismadb.crm_Contact_Enrichment.findFirst({
      where: {
        contactId,
        status: "COMPLETED",
        createdAt: { gte: new Date(Date.now() - SEVEN_DAYS_MS) },
      },
      select: { createdAt: true },
    });

    if (shouldSkipBulkEnrichment(recentEnrichment?.createdAt ?? null)) {
      await prismadb.crm_Contact_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "SKIPPED", error: "Enriched within last 7 days" },
      });
      return { skipped: "recently enriched" };
    }

    // Run enrichment
    const strategy = new AgentEnrichmentStrategy(openaiApiKey!, firecrawlApiKey!);
    const result = await strategy.enrichRow(
      { email: contact.email },
      fields,
      "email"
    );

    // The strategy reports an error instead of throwing it. Not tried again here: each attempt is paid.
    if (result.status === "error") {
      console.error("[enrich-contact]", result.error);
      await markFailed(enrichmentId);
      return { failed: SEARCH_FAILED };
    }

    const stored: StoredEnrichmentResult = {
      enrichments: result.enrichments,
      status: result.status as "completed" | "error" | "skipped",
      error: result.error,
    };

    // Apply only to empty fields
    const updates: Record<string, string> = {};
    for (const [fieldName, enrichment] of Object.entries(result.enrichments)) {
      const contactColumn = contactFieldMap[fieldName as keyof typeof contactFieldMap];
      if (!contactColumn) continue;
      const currentValue = contact[contactColumn] as string | null;
      if (isFieldEmpty(currentValue) && enrichment.value) {
        updates[contactColumn] = String(enrichment.value);
      }
    }

    if (Object.keys(updates).length > 0) {
      await prismadb.crm_Contacts.update({
        where: { id: contactId },
        data: updates,
      });
    }

    await prismadb.crm_Contact_Enrichment.update({
      where: { id: enrichmentId },
      data: { status: "COMPLETED", result: stored as object, error: null },
    });

    return { enriched: true, fieldsApplied: Object.keys(updates) };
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
