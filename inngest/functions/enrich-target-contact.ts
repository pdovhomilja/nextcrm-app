import { inngest } from "@/inngest/client";
import { runEnrichmentAgent } from "@/inngest/functions/run-enrichment-agent";
import { prismadb } from "@/lib/prisma";
import { getApiKey } from "@/lib/api-keys";
import { resolveCompanyDomain, withoutDuplicateLink } from "@/lib/enrichment/e2b/apply-result";
import { agentAnswer, agentFailed, type AgentJob, type AgentStop } from "@/lib/enrichment/e2b/start-check";
import { leftBehindBefore, REASONS } from "@/lib/enrichment/runs";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";

export const enrichTargetContact = inngest.createFunction(
  {
    id: "enrich-target-contact",
    name: "Enrich Target Contact",
    triggers: [{ event: "enrich/target.contact.run" }],
    retries: 2,
    onFailure: async ({ event, step }) => {
      const { contactId } = event.data.event.data as { contactId: string };
      await step.run("mark-failed", () =>
        prismadb.crm_Target_Contact.updateMany({ where: { id: contactId, enrichStatus: "RUNNING" }, data: { enrichStatus: "FAILED" } })
      );
    },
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
            select: { company: true, company_website: true, email: true },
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

    // Back to pending, or failed: both offer the Enrich button again. A person completed meanwhile stays completed.
    const stop = async ({ stopped, reason }: AgentStop) => {
      await prismadb.crm_Target_Contact.updateMany({
        where: { id: contactId, enrichStatus: { not: "COMPLETED" } },
        data: { enrichStatus: stopped === "FAILED" ? "FAILED" : "PENDING" },
      });
      return { [stopped.toLowerCase()]: reason };
    };

    if (!hasApiKey) return stop({ stopped: "FAILED", reason: REASONS.noAnthropicKey });

    // Running from here on, also while it waits: only one job at a time takes a person.
    const taken = await step.run("mark-running", async () => {
      const { count } = await prismadb.crm_Target_Contact.updateMany({
        where: { id: contactId, OR: [{ enrichStatus: { not: "RUNNING" } }, { updatedAt: { lt: leftBehindBefore() } }] },
        data: { enrichStatus: "RUNNING" },
      });
      return count > 0;
    });
    if (!taken) return { skipped: "already waiting or running" };

    const knownDomain = resolveCompanyDomain({
      companyWebsite: contact.target.company_website ?? null,
      email: contact.email ?? contact.target.email ?? null,
      companyName: contact.target.company ?? "",
    });

    const agentOutput = await step.invoke("run-e2b-agent", {
      function: runEnrichmentAgent,
      data: {
        triggeredBy,
        contactId,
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
    }).then(agentAnswer, agentFailed);
    if ("stopped" in agentOutput) return stop(agentOutput);

    const live = await step.run("apply-contact-fields", async () => {
      const personData = (agentOutput.contacts ?? []).find(
        (c) =>
          c.name &&
          contact.name &&
          c.name.toLowerCase().includes(
            (contact.name.split(" ")[0] ?? "").toLowerCase()
          )
      );

      // Only while the target is not archived, and each field only while it still holds the empty value read at the start.
      const where = { id: contactId, target: { deletedAt: null } };
      for (const key of ["title", "linkedinUrl", "phone"] as const) {
        const value = personData?.[key];
        if (!value || !isFieldEmpty(contact[key])) continue;
        const save = (v: string | null | undefined) =>
          prismadb.crm_Target_Contact.updateMany({ where: { ...where, [key]: contact[key] }, data: { [key]: v } });
        await (key === "linkedinUrl" ? withoutDuplicateLink(value, save) : save(value));
      }
      const { count } = await prismadb.crm_Target_Contact.updateMany({ where, data: { enrichStatus: "COMPLETED", enrichedAt: new Date() } });
      return count > 0;
    });
    if (!live) return stop({ stopped: "SKIPPED", reason: REASONS.targetArchived });

    return { enriched: true };
  }
);
