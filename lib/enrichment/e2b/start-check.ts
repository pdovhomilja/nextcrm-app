import { prismadb } from "@/lib/prisma";
import { getApiKey } from "@/lib/api-keys";
import { BULK_TARGET_CHOICES, BULK_TARGET_FIELDS, CONTACTS_OPTION } from "@/lib/enrichment/presets/target-fields";
import { isFieldEmpty } from "@/lib/enrichment/utils/field-utils";
import type { AgentOutput } from "@/lib/enrichment/e2b/apply-result";
import type { AgentEnv } from "@/lib/enrichment/e2b/agent-script";

const HOUR_MS = 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * HOUR_MS;

/** Why no agent was paid for. `reason` is shown to the user. */
export interface AgentStop {
  stopped: "SKIPPED" | "FAILED";
  reason: string;
}

/** For any failed run; the real error can hold agent output and stays in Inngest. */
export const agentFailed = (): AgentStop => ({ stopped: "FAILED", reason: "The search did not finish. Start it again." });

/** A cancelled run reaches the waiting job as a success that carries Inngest's own data instead of an answer. */
export const agentAnswer = (answer: AgentOutput | AgentStop) => ("stopped" in answer || "target" in answer ? answer : agentFailed());

export const NO_API_KEY = "NO_API_KEY: configure ANTHROPIC key in admin or profile settings";

const skip = (reason: string): AgentStop => ({ stopped: "SKIPPED", reason });

export interface TargetRun {
  targetId: string;
  enrichmentId: string;
  /** Names the user chose; none means everything. */
  fields?: string[];
  /** The button on a target: run although the same was looked up in the last 7 days. */
  force?: boolean;
}

export interface AgentJob {
  triggeredBy?: string;
  /** A run for a target; its row in the job list shows running once the agent starts. */
  run?: TargetRun;
  /** A run for one contact person. */
  contactId?: string;
  /** The model key is read here, so that it stays out of the job's stored data. */
  env: Omit<AgentEnv, "ANTHROPIC_API_KEY">;
}

/** What a run still has to look for, or why it has nothing to do. */
export async function planTargetRun(db: Pick<typeof prismadb, "crm_Targets" | "crm_Target_Enrichment">, { targetId, enrichmentId, fields, force }: TargetRun) {
  const target = await db.crm_Targets.findFirst({
    where: { id: targetId, deletedAt: null },
    select: {
      first_name: true, last_name: true,
      email: true, company: true, company_website: true,
      industry: true, employees: true, city: true,
      company_phone: true, social_linkedin: true, social_x: true, description: true,
    },
  });
  if (!target) return skip("Target was archived");
  if (!target.company && !target.email) return skip("No email or company on target");

  // A run without a choice (the button on a target, older jobs) wants everything.
  const chosen = new Set(fields?.length ? fields : BULK_TARGET_CHOICES);
  const current = target as Record<string, string | null>;
  const wantedFields = BULK_TARGET_FIELDS.map((f) => f.name).filter((name) => chosen.has(name) && isFieldEmpty(current[name]));
  const wantsContacts = chosen.has(CONTACTS_OPTION.name);
  const wanted = wantsContacts ? [...wantedFields, CONTACTS_OPTION.name] : wantedFields;
  if (wanted.length === 0) return skip("Nothing to fill: the chosen fields already have a value or cannot be filled");

  const self = await db.crm_Target_Enrichment.findUnique({ where: { id: enrichmentId }, select: { createdAt: true } });
  const same = await db.crm_Target_Enrichment.findFirst({
    where: {
      targetId,
      id: { not: enrichmentId },
      AND: [
        // Only a run that looked for the same things counts; one without fields (NULL or empty) looked for everything.
        { OR: [{ fields: { equals: null } }, { fields: { isEmpty: true } }, { fields: { hasEvery: wanted } }] },
        {
          OR: [
            // All attempts of a run fit in an hour; an older row was left behind by a job that died.
            { status: "RUNNING", updatedAt: { gte: new Date(Date.now() - HOUR_MS) } },
            // Finished while this one waited: the same start twice, forced or not.
            ...(self ? [{ status: "COMPLETED" as const, updatedAt: { gte: self.createdAt } }] : []),
            ...(force ? [] : [{ status: "COMPLETED" as const, createdAt: { gte: new Date(Date.now() - SEVEN_DAYS_MS) } }]),
          ],
        },
      ],
    },
    select: { status: true },
  });
  if (same) return skip(same.status === "RUNNING" ? "The same search is already running" : "Enriched within last 7 days");

  return { target, wantedFields, wantsContacts };
}

/**
 * The last checks before the agent is paid, hours after the job made its own. The lock on the target lets only
 * one of two equal runs through when both get their turn at once.
 */
export async function checkAgentStart({ triggeredBy, run, contactId, env }: AgentJob): Promise<AgentStop | AgentEnv> {
  const user = triggeredBy && (await prismadb.users.findFirst({ where: { id: triggeredBy, userStatus: "ACTIVE" }, select: { id: true } }));
  if (!user) return skip("The user who started this is no longer active");

  const ANTHROPIC_API_KEY = await getApiKey("ANTHROPIC", triggeredBy);
  if (!ANTHROPIC_API_KEY) return { stopped: "FAILED", reason: NO_API_KEY };

  if (!run) {
    const contact = await prismadb.crm_Target_Contact.findFirst({
      where: { id: contactId, target: { deletedAt: null } },
      select: { enrichStatus: true },
    });
    if (!contact) return skip("Target was archived");
    // A run for the target completed this person meanwhile.
    if (contact.enrichStatus !== "RUNNING") return skip("already enriched");
    return { ...env, ANTHROPIC_API_KEY };
  }

  return prismadb.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "crm_Targets" WHERE id = ${run.targetId}::uuid FOR UPDATE`;
    const plan = await planTargetRun(tx, run);
    if ("stopped" in plan) return plan;
    await tx.crm_Target_Enrichment.update({ where: { id: run.enrichmentId }, data: { status: "RUNNING" } });
    return { ...env, WANTED_FIELDS: plan.wantedFields.join(","), ANTHROPIC_API_KEY };
  });
}
