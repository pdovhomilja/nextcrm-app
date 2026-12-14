// The prompt each job really sends: the job runs, and the script it hands to the sandbox is executed with
// the environment it passes and a stubbed Anthropic SDK that records the prompt.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: jest.fn((_config: unknown, handler: unknown) => handler) },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn(async () => "sk-test") }));
jest.mock("@/lib/prisma", () => ({
  prismadb: jest.requireActual("./fake-step").letAgentStart({
    crm_Target_Enrichment: { update: jest.fn(), findFirst: jest.fn(async () => null) },
    crm_Targets: { findUnique: jest.fn(), updateMany: jest.fn() },
    crm_Target_Contact: { findUnique: jest.fn(), update: jest.fn() },
  }),
}));
let dir: string;
jest.mock("e2b", () => ({
  Sandbox: {
    create: jest.fn(async () => ({
      files: { write: async (_path: string, script: string) => writeFileSync(path.join(dir, "agent.mjs"), script) },
      commands: {
        run: async (_command: string, { envs }: { envs: Record<string, string> }) => ({
          exitCode: 0, stderr: "",
          stdout: execFileSync(process.execPath, ["agent.mjs"], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, ...envs } as unknown as NodeJS.ProcessEnv }),
        }),
      },
      kill: async () => {},
    })),
  },
}));

import { prismadb } from "@/lib/prisma";
import { fakeStep } from "./fake-step";
import { enrichTarget } from "@/inngest/functions/enrich-target";
import { enrichTargetContact } from "@/inngest/functions/enrich-target-contact";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const start = async (job: unknown, data: Record<string, unknown>) => {
  await (job as (ctx: unknown) => Promise<unknown>)({ event: { data: { triggeredBy: "u1", ...data } }, step: fakeStep() });
  return readFileSync(path.join(dir, "prompt.txt"), "utf8");
};
const target = (names?: string[]) => start(enrichTarget, { targetId: "t1", enrichmentId: "e1", fields: names?.map((name) => ({ name })) });

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "agent-prompt-"));
  const sdk = path.join(dir, "node_modules", "@anthropic-ai", "sdk");
  mkdirSync(sdk, { recursive: true });
  writeFileSync(path.join(sdk, "package.json"), JSON.stringify({ name: "@anthropic-ai/sdk", type: "module", main: "index.js" }));
  writeFileSync(path.join(sdk, "index.js"), `import { writeFileSync } from 'fs';
export default class { messages = { create: async ({ system }) => { writeFileSync('prompt.txt', system); return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{}' }] }; } } }`);
  db.crm_Targets.findUnique.mockResolvedValue({ id: "t1", first_name: "Eva", last_name: "Example", email: "eva@acme.example", company: "Acme", company_website: null });
  db.crm_Target_Contact.findUnique.mockResolvedValue({
    id: "c1", name: "Jana Sample", email: null, title: null, linkedinUrl: null, phone: null, target: { company: "Acme", company_website: null, email: null },
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const PERSON = '"linkedinUrl": "string or null"';

it("the contact job asks for the person, and for no company data", async () => {
  const prompt = await start(enrichTargetContact, { contactId: "c1" });
  expect(prompt).toContain("Also specifically find Jana Sample's job title and LinkedIn URL.");
  expect(prompt).toContain(PERSON);
  expect(prompt).toContain('"target": {}');
  expect(prompt).not.toMatch(/HQ city|industry/);
});

it("a target run without a choice asks for everything", async () => {
  const prompt = await target();
  expect(prompt).toContain("- Company description, industry, employee count, HQ city");
  expect(prompt).toMatch(/Any email address[\s\S]*Any phone number[\s\S]*LinkedIn company URL \(linkedin.com\/company\/...\), Twitter\/X URL/);
  expect(prompt).toContain("open the /contact or /about page");
  expect(prompt).toContain("Also specifically find Eva Example's job title");
  expect(prompt).toContain(PERSON);
});

it("a target run with ticked fields asks for those only", async () => {
  const prompt = await target(["industry", "city"]);
  expect(prompt).toContain("- Company industry, HQ city\n");
  expect(prompt).not.toMatch(/email address|phone|linkedin|Twitter|C-level|job title|employee/i);
});

it("phone sends the agent to the contact page, without asking for people", async () => {
  const prompt = await target(["company_phone"]);
  expect(prompt).toMatch(/Any phone number[\s\S]*open the \/contact or \/about page/);
  expect(prompt).not.toMatch(/email address|C-level/);
});

it("only the website leaves nothing to scan for", async () => {
  const prompt = await target(["company_website"]);
  expect(prompt).toContain("2. Use browser_open to navigate to the company website and confirm that it belongs to the company.");
  expect(prompt).not.toContain("Scan carefully");
});
