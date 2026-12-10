import { spawn } from "node:child_process";
import { Sandbox } from "e2b";

/**
 * Sandbox backends for the browser enrichment agent.
 *
 * E2B stays the default. Set ENRICHMENT_SANDBOX_PROVIDER=floo to run the same
 * agent script in a Floo sandbox instead. Floo's sandbox SDK is Python-only
 * (the `floo-sandbox` package on PyPI), so that backend shells out to a small
 * Python runner; the server image needs Python 3.10+ with `floo-sandbox`
 * installed. The script, its environment, and the result shape are identical
 * on both backends, so callers do not care which one ran.
 */

export type EnrichmentSandboxProvider = "e2b" | "floo";

export interface AgentRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export function enrichmentSandboxProvider(): EnrichmentSandboxProvider {
  return process.env.ENRICHMENT_SANDBOX_PROVIDER?.toLowerCase() === "floo"
    ? "floo"
    : "e2b";
}

/** The environment variable the selected backend needs, or null if it is set. */
export function missingSandboxKey(): "E2B_API_KEY" | "FLOO_KEY" | null {
  if (enrichmentSandboxProvider() === "floo") {
    return process.env.FLOO_KEY || process.env.FLOO_API_KEY ? null : "FLOO_KEY";
  }
  return process.env.E2B_API_KEY ? null : "E2B_API_KEY";
}

export async function runEnrichmentAgent(options: {
  script: string;
  envs: Record<string, string>;
  timeoutMs: number;
}): Promise<AgentRunResult> {
  return enrichmentSandboxProvider() === "floo"
    ? runOnFloo(options)
    : runOnE2b(options);
}

async function runOnE2b({ script, envs, timeoutMs }: {
  script: string;
  envs: Record<string, string>;
  timeoutMs: number;
}): Promise<AgentRunResult> {
  const sandbox = await Sandbox.create(
    process.env.E2B_ENRICHMENT_TEMPLATE ?? "nextcrm-enrichment",
    { timeoutMs, apiKey: process.env.E2B_API_KEY }
  );
  try {
    await sandbox.files.write("/home/user/agent.mjs", script);
    try {
      const result = await sandbox.commands.run("node /home/user/agent.mjs", {
        timeoutMs: 0, // no per-request timeout; sandbox-level timeout handles the limit
        envs,
      });
      return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
    } catch (cmdErr: unknown) {
      const e = cmdErr as Record<string, unknown>;
      return {
        exitCode: typeof e["exitCode"] === "number" ? e["exitCode"] : 1,
        stdout: typeof e["stdout"] === "string" ? e["stdout"] : "",
        stderr: typeof e["stderr"] === "string" ? e["stderr"] : String(cmdErr),
      };
    }
  } finally {
    await sandbox.kill().catch(() => {});
  }
}

// Reads { flooKey, script, envs, timeoutSeconds } as JSON on stdin (never
// argv, so keys stay out of the process list) and prints the run result as
// JSON on stdout. The default image mirrors e2b.Dockerfile; set
// FLOO_ENRICHMENT_IMAGE to a prebuilt image that already contains Node,
// agent-browser, Chrome and @anthropic-ai/sdk to skip those build steps, and
// FLOO_SANDBOX_APP to choose the Floo app sandboxes are created under.
const FLOO_RUNNER = `
import json
import os
import sys

payload = json.load(sys.stdin)
os.environ["FLOO_API_KEY"] = payload["flooKey"]

import floo_sandbox as floo

app = floo.App.lookup(
    os.environ.get("FLOO_SANDBOX_APP", "nextcrm-enrichment"),
    create_if_missing=True,
)
custom_image = os.environ.get("FLOO_ENRICHMENT_IMAGE")
if custom_image:
    image = floo.Image.from_registry(custom_image)
else:
    image = floo.Image.from_registry("node:22-bookworm").run_commands(
        "npm install -g agent-browser tsx @anthropic-ai/sdk",
        "agent-browser install",
    )
sandbox = floo.Sandbox.create(
    app=app,
    image=image,
    timeout=payload["timeoutSeconds"],
    env=payload["envs"],
)
try:
    sandbox.filesystem.write_text(payload["script"], "/tmp/agent.mjs")
    process = sandbox.exec("node", "/tmp/agent.mjs")
    stdout = process.stdout.read()
    stderr = process.stderr.read()
    exit_code = process.wait()
finally:
    sandbox.terminate()
print(json.dumps({"exitCode": exit_code, "stdout": stdout, "stderr": stderr}))
`;

async function runOnFloo({ script, envs, timeoutMs }: {
  script: string;
  envs: Record<string, string>;
  timeoutMs: number;
}): Promise<AgentRunResult> {
  const flooKey = process.env.FLOO_KEY ?? process.env.FLOO_API_KEY;
  if (!flooKey) throw new Error("FLOO_KEY is not set on the server");

  const payload = JSON.stringify({
    flooKey,
    script,
    envs,
    timeoutSeconds: Math.ceil(timeoutMs / 1000),
  });

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FLOO_PYTHON ?? "python3", ["-c", FLOO_RUNNER], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    // Give image build + sandbox boot headroom beyond the agent's own limit.
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs + 5 * 60 * 1000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Could not start the Floo sandbox runner: ${err.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`Floo sandbox runner exited ${code}: ${stderr || stdout}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as AgentRunResult);
      } catch {
        reject(new Error(`Floo sandbox runner returned invalid output: ${stdout}`));
      }
    });
    child.stdin.end(payload);
  });
}
