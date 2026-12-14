// The queued target job against a real database: which earlier run counts as recent, and what it may write.
// Only the agent's answer, the key and Inngest are mocked.
jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: jest.fn((_config: unknown, handler: unknown) => handler), send: jest.fn(async () => undefined) },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn(async () => "sk-test") }));
const agent = jest.fn();
jest.mock("e2b", () => ({
  Sandbox: { create: jest.fn(async () => ({ files: { write: jest.fn() }, commands: { run: agent }, kill: jest.fn(async () => {}) })) },
}));

import { prismadb } from "@/lib/prisma";
import { fakeStep } from "./fake-step";
import { enrichTarget } from "@/inngest/functions/enrich-target";

const ID = "e6090000-0000-4000-8000-000000000001";
const sendEvent = jest.fn();
const FOUND = { industry: "Robotics", city: "Brno", employees: "50" };
const run = async (data: Record<string, unknown>) =>
  (enrichTarget as unknown as (ctx: unknown) => Promise<unknown>)({
    event: { data: { targetId: ID, ...data } },
    step: fakeStep(sendEvent),
  });
const choose = async (...names: string[]) => {
  const row = await prismadb.crm_Target_Enrichment.create({ data: { targetId: ID, status: "PENDING", fields: names } });
  await run({ enrichmentId: row.id, fields: names.map((name) => ({ name })) });
  return (await prismadb.crm_Target_Enrichment.findUnique({ where: { id: row.id } }))!.status;
};
const stored = () => prismadb.crm_Targets.findUnique({ where: { id: ID }, select: { industry: true, city: true, employees: true } });
const clean = async () => {
  await prismadb.crm_Target_Enrichment.deleteMany({ where: { targetId: ID } });
  await prismadb.crm_Targets.deleteMany({ where: { id: ID } });
};

beforeEach(async () => {
  jest.clearAllMocks();
  agent.mockResolvedValue({ exitCode: 0, stderr: "", stdout: JSON.stringify({ target: FOUND, contacts: [], confidence: {} }) });
  await clean();
  await prismadb.crm_Targets.create({ data: { id: ID, last_name: "Example", company: "Acme", city: "  ", employees: "" } });
});
afterAll(async () => {
  await clean();
  await prismadb.$disconnect();
});

describe("a completed run in the last 7 days", () => {
  it("without a choice (the button on a target) covers every later choice", async () => {
    agent.mockResolvedValueOnce({ exitCode: 0, stderr: "", stdout: '{"target":{},"contacts":[],"confidence":{}}' });
    await run({ force: true });
    const [row] = await prismadb.$queryRaw<{ missing: boolean }[]>`select fields is null as missing from "crm_Target_Enrichment" where "targetId" = ${ID}::uuid`;
    expect(row.missing).toBe(true); // the rows this has to recognise, in old databases too
    expect(await choose("industry", "contacts")).toBe("SKIPPED");
    expect(agent).toHaveBeenCalledTimes(1);
  });

  it.each([
    [["industry", "city"], "SKIPPED"],
    [["employees"], "COMPLETED"],
    [[], "SKIPPED"],
  ])("that looked for %j makes a run for industry %s", async (fields, status) => {
    await prismadb.crm_Target_Enrichment.create({ data: { targetId: ID, status: "COMPLETED", fields } });
    expect(await choose("industry")).toBe(status);
  });
});

describe("writing the answer", () => {
  it("fills empty fields, also blank ones", async () => {
    expect(await choose("industry", "city", "employees")).toBe("COMPLETED");
    expect(await stored()).toEqual(FOUND);
  });

  it("keeps a value typed while the agent works, and fills the others", async () => {
    agent.mockImplementationOnce(async () => {
      await prismadb.crm_Targets.update({ where: { id: ID }, data: { industry: "Typed by a user" } });
      return { exitCode: 0, stderr: "", stdout: JSON.stringify({ target: FOUND, contacts: [], confidence: {} }) };
    });
    expect(await choose("industry", "city")).toBe("COMPLETED");
    expect(await stored()).toEqual({ industry: "Typed by a user", city: "Brno", employees: "" });
  });

  const archive = () => prismadb.crm_Targets.update({ where: { id: ID }, data: { deletedAt: new Date() } });
  const contacts = [{ name: "Eva Example", email: "eva@acme.example", title: null, linkedinUrl: null, phone: null, source: "enriched" }];

  it("adds nothing and starts no paid follow-up job when the target is archived while the agent works", async () => {
    agent.mockImplementationOnce(async () => {
      await archive();
      return { exitCode: 0, stderr: "", stdout: JSON.stringify({ target: FOUND, contacts, confidence: {} }) };
    });
    expect(await choose("industry", "contacts")).toBe("SKIPPED");
    expect((await stored())!.industry).toBeNull();
    expect(await prismadb.crm_Target_Contact.count({ where: { targetId: ID } })).toBe(0);
    expect(sendEvent).not.toHaveBeenCalled();
  });

  it("does not start the agent for a target archived while the job waited", async () => {
    await archive();
    expect(await choose("industry")).toBe("SKIPPED");
    expect(agent).not.toHaveBeenCalled();
  });
});

describe("the status while a job waits for a free place", () => {
  const status = async () => (await prismadb.crm_Target_Enrichment.findFirst({ where: { targetId: ID } }))!.status;

  it("stays pending until the agent starts, then shows running", async () => {
    const step = fakeStep();
    const seen: string[] = [];
    const invoke = step.invoke;
    step.invoke = async (id, options) => { seen.push(await status()); return invoke(id, options); };
    agent.mockImplementationOnce(async () => {
      seen.push(await status());
      return { exitCode: 0, stderr: "", stdout: '{"target":{},"contacts":[],"confidence":{}}' };
    });
    await (enrichTarget as unknown as (ctx: unknown) => Promise<unknown>)({ event: { data: { targetId: ID } }, step });
    expect(seen).toEqual(["PENDING", "RUNNING"]);
    expect(await status()).toBe("COMPLETED");
  });
});
