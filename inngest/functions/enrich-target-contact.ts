import { inngest } from "@/inngest/client";
import { runEnrichmentAgent, type AgentJob } from "@/inngest/functions/run-enrichment-agent";
import { prismadb } from "@/lib/prisma";
import { getApiKey } from "@/lib/api-keys";
import { resolveCompanyDomain } from "@/lib/enrichment/e2b/apply-result";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";


export const enrichTargetContact = inngest.createFunction(
  {
    id: "enrich-target-contact",
    name: "Enrich Target Contact",
    triggers: [{ event: "enrich/target.contact.run" }],
    retries: 2,
  },
  async ({ event, step }) => {
    const { contactId, triggeredBy } = event.data as {
      contactId: string;
      triggeredBy?: string;
    };

    const contact = await step.run("load-contact", () =>
      prismadb.crm_Target_Contact.findUnique({
        where: { id: contactId },
        select: {
          id: true, name: true, email: true, title: true, linkedinUrl: true, phone: true,
          target: {
            select: { id: true, company: true, company_website: true, email: true },
          },
        },
      })
    );

    if (!contact) return { skipped: "contact not found" };

    const skipReason = await step.run("check-already-enriched", async () => {
      if (!contact.title || !contact.linkedinUrl) return null;
      await prismadb.crm_Target_Contact.update({
        where: { id: contactId },
        data: { enrichStatus: "COMPLETED", enrichedAt: new Date() },
      });
      return "already enriched";
    });
    if (skipReason) return { skipped: skipReason };

    // Only whether a key exists goes into step state; the key itself is read
    // again inside the agent step.
    const hasApiKey = await step.run("resolve-api-key", async () =>
      Boolean(await getApiKey("ANTHROPIC", triggeredBy))
    );

    if (!hasApiKey) {
      await prismadb.crm_Target_Contact.update({
        where: { id: contactId },
        data: { enrichStatus: "FAILED" },
      });
      return;
    }

    await step.run("mark-running", () =>
      prismadb.crm_Target_Contact.update({
        where: { id: contactId },
        data: { enrichStatus: "RUNNING" },
      })
    );

    const knownDomain = resolveCompanyDomain({
      companyWebsite: contact.target.company_website ?? null,
      email: contact.email ?? contact.target.email ?? null,
      companyName: contact.target.company ?? "",
    });

    const agentOutput = await step.invoke("run-e2b-agent", {
      function: runEnrichmentAgent,
      data: {
        targetId: contact.target.id,
        triggeredBy,
        env: {
          COMPANY_NAME: contact.target.company ?? "",
          COMPANY_WEBSITE: contact.target.company_website ?? "",
          TARGET_EMAIL: contact.email ?? contact.target.email ?? "",
          TARGET_NAME: contact.name ?? "",
          KNOWN_DOMAIN: knownDomain ?? "",
          // This job reads only people from the answer.
          WANTED_FIELDS: "",
          WANT_CONTACTS: "yes",
        },
      } satisfies AgentJob,
    });

    if (!agentOutput) {
      await prismadb.crm_Target_Contact.update({ where: { id: contactId }, data: { enrichStatus: "PENDING" } });
      return { skipped: "target archived" };
    }

    await step.run("apply-contact-fields", async () => {
      const personData = (agentOutput.contacts ?? []).find(
        (c) =>
          c.name &&
          contact.name &&
          c.name.toLowerCase().includes(
            (contact.name.split(" ")[0] ?? "").toLowerCase()
          )
      );

      const updates: Record<string, unknown> = {};
      if (isFieldEmpty(contact.title) && personData?.title) updates.title = personData.title;
      if (isFieldEmpty(contact.linkedinUrl) && personData?.linkedinUrl) updates.linkedinUrl = personData.linkedinUrl;
      if (isFieldEmpty(contact.phone) && personData?.phone) updates.phone = personData.phone;

      updates.enrichStatus = "COMPLETED";
      updates.enrichedAt = new Date();

      await prismadb.crm_Target_Contact.update({ where: { id: contactId }, data: updates });
      return { applied: Object.keys(updates) };
    });

    return { enriched: true };
  }
);
