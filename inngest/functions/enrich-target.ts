import { inngest } from "@/inngest/client";
import { runEnrichmentAgent } from "@/inngest/functions/run-enrichment-agent";
import { prismadb } from "@/lib/prisma";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";
import { getApiKey } from "@/lib/api-keys";
import { resolveCompanyDomain, filterByConfidence, buildContactUpsertKey, withoutDuplicateLink } from "@/lib/enrichment/e2b/apply-result";
import { agentAnswer, agentFailed, planTargetRun, type AgentJob, type AgentStop, type TargetRun } from "@/lib/enrichment/e2b/start-check";
import { REASONS } from "@/lib/enrichment/runs";
import type { EnrichmentField } from "@/lib/enrichment/types";

export const enrichTarget = inngest.createFunction(
  {
    id: "enrich-target",
    name: "Enrich Target",
    triggers: [{ event: "enrich/target.run" }],
    retries: 3,
    onFailure: async ({ event, step }) => {
      const { enrichmentId } = event.data.event.data as { enrichmentId?: string };
      // Only a job queued before its row was created by the caller has no id.
      if (!enrichmentId) return;
      await step.run("mark-failed", () =>
        prismadb.crm_Target_Enrichment.updateMany({
          where: { id: enrichmentId, status: { in: ["PENDING", "RUNNING"] } },
          data: { status: "FAILED", error: REASONS.searchFailed },
        })
      );
    },
  },
  async ({ event, step }) => {
    const { targetId, enrichmentId: incomingEnrichmentId, fields, triggeredBy, force } = event.data as {
      targetId: string;
      enrichmentId?: string;
      fields?: EnrichmentField[];
      triggeredBy?: string;
      force?: boolean;
    };

    // Create an enrichment log row if one wasn't pre-created by the caller.
    const enrichmentId = await step.run("ensure-enrichment-log", async () => {
      if (incomingEnrichmentId) return incomingEnrichmentId;
      const row = await prismadb.crm_Target_Enrichment.create({
        data: { targetId, status: "PENDING", triggeredBy: triggeredBy ?? null },
        select: { id: true },
      });
      return row.id;
    });

    // Only whether a key exists goes into step state; the key itself is read
    // again inside the agent step.
    const hasApiKey = await step.run("resolve-api-key", async () =>
      Boolean(await getApiKey("ANTHROPIC", triggeredBy))
    );

    const stop = async ({ stopped, reason }: AgentStop) => {
      await prismadb.crm_Target_Enrichment.update({ where: { id: enrichmentId }, data: { status: stopped, error: reason } });
      return { [stopped.toLowerCase()]: reason };
    };

    if (!hasApiKey) return stop({ stopped: "FAILED", reason: REASONS.noAnthropicKey });

    // Asked again right before the agent starts. Here it keeps a run without work from taking a place in the limit.
    const run: TargetRun = { targetId, enrichmentId, fields: fields?.map((f) => f.name), force };
    const plan = await step.run("plan-run", () => planTargetRun(prismadb, run));
    if ("stopped" in plan) return stop(plan);
    // `target` holds the values the plan was made from; the writes below compare with them.
    const { target, wantedFields, wantsContacts } = plan;
    const current = target as Record<string, string | null>;

    const knownDomain = resolveCompanyDomain({
      companyWebsite: target.company_website ?? null,
      email: target.email ?? null,
      companyName: target.company ?? "",
    });

    const agentOutput = await step.invoke("run-e2b-agent", {
      function: runEnrichmentAgent,
      data: {
        triggeredBy,
        run,
        env: {
          COMPANY_NAME: target.company ?? "",
          COMPANY_WEBSITE: target.company_website ?? "",
          TARGET_EMAIL: target.email ?? "",
          TARGET_NAME: [target.first_name, target.last_name].filter(Boolean).join(" "),
          KNOWN_DOMAIN: knownDomain ?? "",
          WANTED_FIELDS: wantedFields.join(","),
          WANT_CONTACTS: wantsContacts ? "yes" : "",
        },
      } satisfies AgentJob,
    }).then(agentAnswer, agentFailed);
    if ("stopped" in agentOutput) return stop(agentOutput);

    const live = await step.run("check-archived", () =>
      prismadb.crm_Targets.findFirst({ where: { id: targetId, deletedAt: null }, select: { id: true } })
    );
    if (!live) return stop({ stopped: "SKIPPED", reason: REASONS.targetArchived });

    await step.run("apply-target-fields", async () => {
      const filtered = filterByConfidence(agentOutput.target, agentOutput.confidence);
      const applied: string[] = [];

      for (const name of wantedFields) {
        const value = filtered[name];
        if (!value) continue;
        // Written only while the field still holds the empty value read at the start: somebody may have typed one in since.
        const { count } = await prismadb.crm_Targets.updateMany({
          where: { id: targetId, deletedAt: null, [name]: current[name] },
          data: { [name]: value },
        });
        if (count > 0) applied.push(name);
      }
      return { applied };
    });

    const contactIds = await step.run("upsert-contacts", async () => {
      const ids: string[] = [];
      if (!wantsContacts) return ids;
      for (const contact of agentOutput.contacts ?? []) {
        if (!contact.email && !contact.linkedinUrl) continue;
        const whereKey = buildContactUpsertKey(targetId, contact);
        const complete = Boolean(contact.title && contact.linkedinUrl);
        // An existing contact keeps its values; the agent only fills empty fields.
        const row = await withoutDuplicateLink(contact.linkedinUrl, (linkedinUrl) => prismadb.crm_Target_Contact.upsert({
          where: whereKey as Parameters<typeof prismadb.crm_Target_Contact.upsert>[0]["where"],
          create: {
            targetId,
            name: contact.name,
            email: contact.email,
            title: contact.title,
            linkedinUrl,
            phone: contact.phone,
            source: "enriched",
            enrichStatus: complete ? "COMPLETED" : "PENDING",
            enrichedAt: complete ? new Date() : null,
          },
          update: {},
          select: { id: true, name: true, title: true, linkedinUrl: true, enrichStatus: true },
        }));

        const fills: Record<string, string> = {};
        for (const key of ["name", "title", "linkedinUrl"] as const) {
          const v = contact[key];
          if (v && isFieldEmpty(row[key])) fills[key] = v;
        }
        const merged = { ...row, ...fills };
        // A person whose own job is waiting stays with that job; a second one stops by itself.
        const status = merged.title && merged.linkedinUrl ? "COMPLETED" : row.enrichStatus === "RUNNING" ? "RUNNING" : "PENDING";
        if (Object.keys(fills).length > 0 || status !== row.enrichStatus) {
          await withoutDuplicateLink(fills.linkedinUrl, (linkedinUrl) => prismadb.crm_Target_Contact.update({
            where: { id: row.id },
            data: { ...fills, linkedinUrl, enrichStatus: status, enrichedAt: status === "COMPLETED" ? new Date() : null },
          }));
        }
        if (status !== "COMPLETED") ids.push(row.id);
      }
      return ids;
    });

    if (contactIds.length > 0) {
      await step.sendEvent(
        "fan-out-contact-enrichment",
        contactIds.map((contactId) => ({
          name: "enrich/target.contact.run",
          data: { contactId, triggeredBy },
        }))
      );
    }

    await prismadb.crm_Target_Enrichment.update({
      where: { id: enrichmentId },
      data: { status: "COMPLETED" },
    });

    return { enriched: true, contactsFound: agentOutput.contacts?.length ?? 0 };
  }
);
