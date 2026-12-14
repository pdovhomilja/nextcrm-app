import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";
import { getApiKey } from "@/lib/api-keys";
import { agentRun } from "@/lib/enrichment/e2b/agent-script";
import { resolveCompanyDomain, filterByConfidence, buildContactUpsertKey, type AgentOutput } from "@/lib/enrichment/e2b/apply-result";
import { parseAgentOutput } from "@/lib/enrichment/e2b/agent-output";
import { Sandbox } from "e2b";
import { BULK_TARGET_FIELDS, CONTACTS_OPTION } from "@/lib/enrichment/presets/target-fields";
import type { EnrichmentField } from "@/lib/enrichment/types";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const SANDBOX_TIMEOUT_MS = 5 * 60 * 1000;

/** Exported for unit testing. */
export function shouldSkipTargetEnrichment(lastCompletedAt: Date | null): boolean {
  if (!lastCompletedAt) return false;
  return Date.now() - lastCompletedAt.getTime() < SEVEN_DAYS_MS;
}

const EVERYTHING = [...BULK_TARGET_FIELDS.map((f) => f.name), CONTACTS_OPTION.name];

export const enrichTarget = inngest.createFunction(
  {
    id: "enrich-target",
    name: "Enrich Target",
    triggers: [{ event: "enrich/target.run" }],
    retries: 3,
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
        data: { targetId, status: "RUNNING", triggeredBy: triggeredBy ?? null },
        select: { id: true },
      });
      return row.id;
    });

    // Only whether a key exists goes into step state; the key itself is read
    // again inside the agent step.
    const hasApiKey = await step.run("resolve-api-key", async () =>
      Boolean(await getApiKey("ANTHROPIC", triggeredBy))
    );

    if (!hasApiKey) {
      await prismadb.crm_Target_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "FAILED", error: "NO_API_KEY: configure ANTHROPIC key in admin or profile settings" },
      });
      return;
    }

    const target = await step.run("load-target", () =>
      prismadb.crm_Targets.findUnique({
        where: { id: targetId },
        select: {
          id: true, first_name: true, last_name: true,
          email: true, company: true, company_website: true,
          industry: true, employees: true, city: true,
          company_phone: true, social_linkedin: true, social_x: true, description: true,
        },
      })
    );

    if (!target?.company && !target?.email) {
      await prismadb.crm_Target_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "SKIPPED", error: "No email or company on target" },
      });
      return { skipped: "no email or company" };
    }

    // A run without a choice (the button on a target, older jobs) wants everything.
    const chosen = new Set(fields?.length ? fields.map((f) => f.name) : EVERYTHING);
    const current = target as unknown as Record<string, string | null>;
    const wantedFields = BULK_TARGET_FIELDS.map((f) => f.name).filter((name) => chosen.has(name) && isFieldEmpty(current[name]));
    const wantsContacts = chosen.has(CONTACTS_OPTION.name);
    const wanted = wantsContacts ? [...wantedFields, CONTACTS_OPTION.name] : wantedFields;

    if (wanted.length === 0) {
      await prismadb.crm_Target_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "SKIPPED", error: "Nothing to fill: the chosen fields already have a value or cannot be filled" },
      });
      return { skipped: "nothing to fill" };
    }

    // Only a run that looked for the same things counts; one without fields (NULL or empty) looked for everything.
    const recentEnrichment = await prismadb.crm_Target_Enrichment.findFirst({
      where: {
        targetId,
        status: "COMPLETED",
        createdAt: { gte: new Date(Date.now() - SEVEN_DAYS_MS) },
        OR: [{ fields: { equals: null } }, { fields: { isEmpty: true } }, { fields: { hasEvery: wanted } }],
      },
      select: { createdAt: true },
    });

    if (!force && shouldSkipTargetEnrichment(recentEnrichment?.createdAt ?? null)) {
      await prismadb.crm_Target_Enrichment.update({
        where: { id: enrichmentId },
        data: { status: "SKIPPED", error: "Enriched within last 7 days" },
      });
      return { skipped: "recently enriched" };
    }

    await prismadb.crm_Target_Enrichment.update({
      where: { id: enrichmentId },
      data: { status: "RUNNING" },
    });

    const agentOutput = await step.run("run-e2b-agent", async (): Promise<AgentOutput> => {
      const knownDomain = resolveCompanyDomain({
        companyWebsite: target.company_website ?? null,
        email: target.email ?? null,
        companyName: target.company ?? "",
      });

      const anthropicKey = await getApiKey("ANTHROPIC", triggeredBy);
      if (!anthropicKey) throw new Error("NO_API_KEY");

      const { script, envs } = agentRun({
        ANTHROPIC_API_KEY: anthropicKey,
        COMPANY_NAME: target.company ?? "",
        COMPANY_WEBSITE: target.company_website ?? "",
        TARGET_EMAIL: target.email ?? "",
        TARGET_NAME: [target.first_name, target.last_name].filter(Boolean).join(" "),
        KNOWN_DOMAIN: knownDomain ?? "",
        WANTED_FIELDS: wantedFields.join(","),
        WANT_CONTACTS: wantsContacts ? "yes" : "",
      });

      const sandbox = await Sandbox.create(
        process.env.E2B_ENRICHMENT_TEMPLATE ?? "nextcrm-enrichment",
        {
          timeoutMs: SANDBOX_TIMEOUT_MS,
          apiKey: process.env.E2B_API_KEY,
        }
      );

      try {
        await sandbox.files.write("/home/user/agent.mjs", script);
        let result: { exitCode: number; stdout: string; stderr: string };
        try {
          result = await sandbox.commands.run("node /home/user/agent.mjs", {
            timeoutMs: 0, // no per-request timeout; sandbox-level timeout handles the limit
            envs,
          });
        } catch (cmdErr: unknown) {
          const e = cmdErr as Record<string, unknown>;
          throw new Error(`Agent failed: ${e["stderr"] ?? e["stdout"] ?? String(cmdErr)}`);
        }

        if (result.exitCode !== 0) {
          throw new Error(`Agent exited ${result.exitCode}: ${result.stderr || result.stdout}`);
        }

        return parseAgentOutput(result.stdout);
      } finally {
        await sandbox.kill().catch(() => {});
      }
    });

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
        const row = await prismadb.crm_Target_Contact.upsert({
          where: whereKey as Parameters<typeof prismadb.crm_Target_Contact.upsert>[0]["where"],
          create: {
            targetId,
            name: contact.name,
            email: contact.email,
            title: contact.title,
            linkedinUrl: contact.linkedinUrl,
            phone: contact.phone,
            source: "enriched",
            enrichStatus: complete ? "COMPLETED" : "PENDING",
            enrichedAt: complete ? new Date() : null,
          },
          update: {},
          select: { id: true, name: true, title: true, linkedinUrl: true, enrichStatus: true },
        });

        const fills: Record<string, string> = {};
        for (const key of ["name", "title", "linkedinUrl"] as const) {
          const v = contact[key];
          if (v && isFieldEmpty(row[key])) fills[key] = v;
        }
        const merged = { ...row, ...fills };
        const status = merged.title && merged.linkedinUrl ? "COMPLETED" : "PENDING";
        if (Object.keys(fills).length > 0 || status !== row.enrichStatus) {
          await prismadb.crm_Target_Contact.update({
            where: { id: row.id },
            data: { ...fills, enrichStatus: status, enrichedAt: status === "COMPLETED" ? new Date() : null },
          });
        }
        if (status === "PENDING") ids.push(row.id);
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
