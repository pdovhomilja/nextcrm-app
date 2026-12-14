import { inngest } from "@/inngest/client";
import { agentRun } from "@/lib/enrichment/e2b/agent-script";
import { parseAgentOutput } from "@/lib/enrichment/e2b/agent-output";
import type { AgentOutput } from "@/lib/enrichment/e2b/apply-result";
import { checkAgentStart, type AgentJob, type AgentStop } from "@/lib/enrichment/e2b/start-check";
import { Sandbox } from "e2b";

const SANDBOX_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * One paid run of the enrichment agent. Both target jobs invoke it, so one limit per user covers them, and a
 * job that is skipped before this point takes nothing from it. Runs over the limit wait.
 *
 * Inngest lets `limit` runs start at once and frees the places evenly over the period, so any hour has at most
 * twice the limit: 200 runs.
 */
export const runEnrichmentAgent = inngest.createFunction(
  {
    id: "run-enrichment-agent",
    name: "Run Enrichment Agent",
    throttle: { limit: 100, period: "1h", key: "event.data.triggeredBy" },
    concurrency: { limit: 5, key: "event.data.triggeredBy" },
    retries: 3,
  },
  async ({ event, step }) => {
    return step.run("run-e2b-agent", async (): Promise<AgentOutput | AgentStop> => {
      const start = await checkAgentStart(event.data as AgentJob);
      if ("stopped" in start) return start;
      const { script, envs } = agentRun(start);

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
  }
);
