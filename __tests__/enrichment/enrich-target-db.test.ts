// The queued jobs for a target and its contact people against a real database: when they pay for a run, and what they write.
// Only the agent's answer, the key and Inngest are mocked.
jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: jest.fn((config: object, handler: object) => Object.assign(handler, { config })), send: jest.fn(async () => undefined) },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn(async () => "sk-test") }));
const agent = jest.fn();
jest.mock("e2b", () => ({
  Sandbox: { create: jest.fn(async () => ({ files: { write: jest.fn() }, commands: { run: agent }, kill: jest.fn(async () => {}) })) },
}));

import { prismadb } from "@/lib/prisma";
import { fakeStep } from "./fake-step";
import { getApiKey } from "@/lib/api-keys";
import { enrichTarget } from "@/inngest/functions/enrich-target";
import { enrichTargetContact } from "@/inngest/functions/enrich-target-contact";

const ID = "e6090000-0000-4000-8000-000000000001";
const USER = "e6110000-0000-4000-8000-000000000001";
const sendEvent = jest.fn();
const FOUND = { industry: "Robotics", city: "Brno", employees: "50" };
const run = async (data: Record<string, unknown>) =>
  (enrichTarget as unknown as (ctx: unknown) => Promise<unknown>)({
    event: { data: { targetId: ID, triggeredBy: USER, ...data } },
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
  await prismadb.users.deleteMany({ where: { id: USER } });
};

beforeEach(async () => {
  jest.clearAllMocks();
  agent.mockResolvedValue({ exitCode: 0, stderr: "", stdout: JSON.stringify({ target: FOUND, contacts: [], confidence: {} }) });
  await clean();
  await prismadb.users.create({ data: { id: USER, email: "enrich-target-db@example.com", role: "user", userStatus: "ACTIVE" } });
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

it("a completed run from more than 7 days ago does not count", async () => {
  const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  await prismadb.crm_Target_Enrichment.create({ data: { targetId: ID, status: "COMPLETED", fields: [], createdAt: old, updatedAt: old } });
  expect(await choose("industry")).toBe("COMPLETED");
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
    await (enrichTarget as unknown as (ctx: unknown) => Promise<unknown>)({ event: { data: { targetId: ID, triggeredBy: USER } }, step });
    expect(seen).toEqual(["PENDING", "RUNNING"]);
    expect(await status()).toBe("COMPLETED");
  });
});

// A start whose job has passed its first checks and now waits: what happens meanwhile, then the agent's turn.
const waitingStep = (meanwhile: () => Promise<unknown>) => {
  const step = fakeStep(sendEvent);
  const invoke = step.invoke;
  step.invoke = async (id, options) => { await meanwhile(); return invoke(id, options); };
  return step;
};
const start = async (names: string[], step = fakeStep(sendEvent), data: object = {}) => {
  const row = await prismadb.crm_Target_Enrichment.create({ data: { targetId: ID, status: "PENDING", fields: names } });
  await (enrichTarget as unknown as (ctx: unknown) => Promise<unknown>)({
    event: { data: { targetId: ID, triggeredBy: USER, enrichmentId: row.id, fields: names.map((name) => ({ name })), ...data } }, step,
  });
  return (await prismadb.crm_Target_Enrichment.findUnique({ where: { id: row.id } }))!;
};
const contactRow = () => prismadb.crm_Target_Contact.findFirst({ where: { targetId: ID } });
const startContact = async (step = fakeStep(sendEvent)) => {
  const { id } = (await contactRow()) ?? (await prismadb.crm_Target_Contact.create({ data: { targetId: ID, name: "Eva Example" } }));
  const result = await (enrichTargetContact as unknown as (ctx: unknown) => Promise<unknown>)({ event: { data: { contactId: id, triggeredBy: USER } }, step });
  return { result, row: (await contactRow())! };
};
const evaFound = { exitCode: 0, stderr: "", stdout: JSON.stringify({ target: {}, confidence: {}, contacts: [{ name: "Eva Example", email: null, title: "CEO", linkedinUrl: "https://www.linkedin.com/in/eva", phone: null, source: "enriched" }] }) };
const deactivate = () => prismadb.users.update({ where: { id: USER }, data: { userStatus: "INACTIVE" } });
const archiveTarget = () => prismadb.crm_Targets.update({ where: { id: ID }, data: { deletedAt: new Date() } });
const failing = () => {
  const step = fakeStep(sendEvent);
  step.invoke = async () => { throw new Error("Agent exited 1: sk-secret"); };
  return step;
};

describe("a job whose agent run fails, is cancelled or cannot start", () => {
  it("ends as failed with a fixed text", async () => {
    const row = await start(["industry"], failing());
    expect(row).toMatchObject({ status: "FAILED", error: "The search did not finish. Start it again." });
    expect((await startContact(failing())).row.enrichStatus).toBe("FAILED");
  });

  it("ends as failed when the run is cancelled: Inngest then answers with its own data, not with an error", async () => {
    const cancelled = () => {
      const step = fakeStep(sendEvent);
      step.invoke = async () => ({ data: { _inngest: { status: "Cancelled" }, event: {} } });
      return step;
    };
    expect(await start(["industry"], cancelled())).toMatchObject({ status: "FAILED", error: "The search did not finish. Start it again." });
    expect((await startContact(cancelled())).row.enrichStatus).toBe("FAILED");
  });

  it("says so when the key is removed while it waits", async () => {
    const noKey = () => waitingStep(async () => { (getApiKey as jest.Mock).mockResolvedValueOnce(null); });
    expect(await start(["industry"], noKey())).toMatchObject({ status: "FAILED", error: expect.stringContaining("NO_API_KEY") });
    expect((await startContact(noKey())).row.enrichStatus).toBe("FAILED");
    expect(agent).not.toHaveBeenCalled();
  });
});

describe("a user deactivated while the job waits", () => {
  it("pays for nothing and says why", async () => {
    expect(await start(["industry"], waitingStep(deactivate))).toMatchObject({ status: "SKIPPED", error: "The user who started this is no longer active" });
    const { result, row } = await startContact();
    expect(result).toEqual({ skipped: "The user who started this is no longer active" });
    expect(row.enrichStatus).toBe("PENDING");
    expect(agent).not.toHaveBeenCalled();
  });
});

describe("a target started again while it waits", () => {
  it.each([[{}], [{ force: true }]])("pays once, also when the first run found nothing (%j)", async (data) => {
    agent.mockResolvedValue({ exitCode: 0, stderr: "", stdout: '{"target":{},"contacts":[],"confidence":{}}' });
    const second = await start(["industry"], waitingStep(() => start(["industry"])), data);
    expect(second.status).toBe("SKIPPED");
    expect(agent).toHaveBeenCalledTimes(1);
  });

  it("pays once when both get their turn at the same moment", async () => {
    let waiting = 0;
    let go = () => {};
    const both = new Promise<void>((resolve) => { go = resolve; });
    const together = () => waitingStep(async () => { if (++waiting === 2) go(); await both; });
    agent.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { exitCode: 0, stderr: "", stdout: JSON.stringify({ target: FOUND, contacts: [], confidence: {} }) };
    });
    const rows = await Promise.all([start(["industry"], together()), start(["industry"], together())]);
    expect(rows.map((r) => r.status).sort()).toEqual(["COMPLETED", "SKIPPED"]);
    expect(agent).toHaveBeenCalledTimes(1);
  });

  it("looks for other fields in a second run, and only for those still empty", async () => {
    const second = await start(["industry", "city"], waitingStep(() => start(["industry"])));
    expect(second.status).toBe("COMPLETED");
    expect(agent).toHaveBeenCalledTimes(2);
    expect(agent.mock.calls[1][1].envs.WANTED_FIELDS).toBe("city");
    expect(await stored()).toMatchObject({ industry: "Robotics", city: "Brno" });
  });

  it("tries again after the first run failed", async () => {
    expect((await start(["industry"], failing())).status).toBe("FAILED");
    expect((await start(["industry"])).status).toBe("COMPLETED");
  });

  it("the button on the target still starts a new run after a completed one", async () => {
    await start(["employees", "contacts"]);
    expect((await start(["city", "contacts"], undefined, { force: true })).status).toBe("COMPLETED");
    expect((await start(["contacts"], undefined, { force: true })).status).toBe("COMPLETED");
    expect(agent).toHaveBeenCalledTimes(3);
  });
});

describe("a contact person", () => {
  it("is filled", async () => {
    agent.mockResolvedValue(evaFound);
    expect((await startContact()).row).toMatchObject({ title: "CEO", linkedinUrl: "https://www.linkedin.com/in/eva", enrichStatus: "COMPLETED" });
  });

  it("started again while waiting pays once", async () => {
    agent.mockResolvedValue(evaFound);
    const { row } = await startContact(waitingStep(() => startContact()));
    expect(agent).toHaveBeenCalledTimes(1);
    expect(row.enrichStatus).toBe("COMPLETED");
  });

  it("found again by a run for the target keeps waiting", async () => {
    const found = { ...JSON.parse(evaFound.stdout).contacts[0], title: null };
    await prismadb.crm_Target_Contact.create({ data: { targetId: ID, name: "Eva Example", linkedinUrl: found.linkedinUrl, enrichStatus: "RUNNING" } });
    agent.mockResolvedValue({ ...evaFound, stdout: JSON.stringify({ target: {}, contacts: [found], confidence: {} }) });
    await start(["contacts"]);
    expect((await contactRow())!.enrichStatus).toBe("RUNNING");
    agent.mockClear();
    await startContact();
    expect(agent).not.toHaveBeenCalled();
  });

  it("stays as it is when the target is archived while the job waits or the agent works", async () => {
    const empty = { title: null, linkedinUrl: null, enrichStatus: "PENDING" };
    agent.mockImplementationOnce(async () => { await archiveTarget(); return evaFound; });
    expect((await startContact()).row).toMatchObject(empty);
    const { result, row } = await startContact();
    expect(result).toEqual({ skipped: "Target was archived" });
    expect(row).toMatchObject(empty);
    expect(agent).toHaveBeenCalledTimes(1);
  });
});

it("keeps a value typed right after the job looked at the target", async () => {
  const step = fakeStep(sendEvent);
  const run = step.run;
  step.run = async (id, fn) => {
    const out = await run(id, fn);
    if (id === "plan-run") await prismadb.crm_Targets.update({ where: { id: ID }, data: { industry: "Typed by a user" } });
    return out;
  };
  expect((await start(["industry", "employees"], step)).status).toBe("COMPLETED");
  expect(await stored()).toMatchObject({ industry: "Typed by a user", employees: "50" });
});

describe("a status left behind by a job that died", () => {
  const HOUR = 60 * 60 * 1000;
  const ago = (ms: number) => new Date(Date.now() - ms);

  it.each([[0.9, "SKIPPED"], [1.1, "COMPLETED"]])("a target on running for %d hours: a new start is %s", async (hours, status) => {
    await prismadb.crm_Target_Enrichment.create({ data: { targetId: ID, status: "RUNNING", fields: ["industry"], updatedAt: ago(hours * HOUR) } });
    expect((await start(["industry"])).status).toBe(status);
  });

  it.each([[23, 0], [25, 1]])("a contact person on running for %d hours: the agent starts %d times", async (hours, times) => {
    await prismadb.crm_Target_Contact.create({ data: { targetId: ID, name: "Eva Example", enrichStatus: "RUNNING", updatedAt: ago(hours * HOUR) } });
    await startContact();
    expect(agent).toHaveBeenCalledTimes(times);
  });
});

it("a contact person completed while the job waits stays completed and costs nothing", async () => {
  const { row } = await startContact(waitingStep(() => prismadb.crm_Target_Contact.updateMany({ where: { targetId: ID }, data: { title: "CTO", enrichStatus: "COMPLETED" } })));
  expect(row).toMatchObject({ title: "CTO", enrichStatus: "COMPLETED" });
  expect(agent).not.toHaveBeenCalled();
});

describe("a LinkedIn link another contact of the target already has", () => {
  const LINK = "https://www.linkedin.com/in/eva";
  const found = (contacts: object[]) => ({ exitCode: 0, stderr: "", stdout: JSON.stringify({ target: { industry: "Robotics" }, confidence: {}, contacts }) });
  const person = (over: object) => ({ name: "Eva Example", email: null, title: null, linkedinUrl: null, phone: null, source: "enriched", ...over });
  const byEmail = (email: string) => prismadb.crm_Target_Contact.findFirst({ where: { targetId: ID, email } });

  beforeEach(() => prismadb.crm_Target_Contact.create({ data: { targetId: ID, name: "Eva by hand", email: "old@acme.example", linkedinUrl: LINK } }));

  it("costs a contact person only the link", async () => {
    const eva = await prismadb.crm_Target_Contact.create({ data: { targetId: ID, name: "Eva Example", email: "eva@acme.example" } });
    agent.mockResolvedValue(found([person({ title: "CEO", linkedinUrl: LINK, phone: "+420 000 000 000" })]));
    await (enrichTargetContact as unknown as (ctx: unknown) => Promise<unknown>)({ event: { data: { contactId: eva.id, triggeredBy: USER } }, step: fakeStep() });
    expect(await byEmail("eva@acme.example")).toMatchObject({ title: "CEO", linkedinUrl: null, phone: "+420 000 000 000", enrichStatus: "COMPLETED" });
  });

  it("costs a run for the target only the link: every person is saved and the follow-up jobs start", async () => {
    await prismadb.crm_Target_Contact.create({ data: { targetId: ID, name: null, email: "known@acme.example" } });
    agent.mockResolvedValue(found([
      person({ email: "new@acme.example", title: "CEO", linkedinUrl: LINK }),
      person({ name: "Jan Example", email: "known@acme.example", title: "CFO", linkedinUrl: LINK }),
      person({ name: "Ota Example", email: "ota@acme.example" }),
    ]));
    expect((await start(["industry", "contacts"])).status).toBe("COMPLETED");
    expect(await byEmail("new@acme.example")).toMatchObject({ title: "CEO", linkedinUrl: null });
    expect(await byEmail("known@acme.example")).toMatchObject({ name: "Jan Example", title: "CFO", linkedinUrl: null });
    const ota = await byEmail("ota@acme.example");
    // Only Ota still lacks something that can be looked up.
    expect(sendEvent.mock.calls[0][1]).toEqual([expect.objectContaining({ data: { contactId: ota!.id, triggeredBy: USER } })]);
  });
});

describe("a job that fails outside the paid run", () => {
  const giveUp = (job: unknown, data: object) =>
    (job as { config: { onFailure: (ctx: unknown) => Promise<unknown> } }).config.onFailure({ event: { data: { event: { data } } }, error: new Error("sk-secret"), step: fakeStep() });

  it("ends as failed with a fixed text, unless it had already ended", async () => {
    const [open, done] = await Promise.all((["RUNNING", "COMPLETED"] as const).map((status) => prismadb.crm_Target_Enrichment.create({ data: { targetId: ID, status } })));
    for (const row of [open, done]) await giveUp(enrichTarget, { targetId: ID, enrichmentId: row.id });
    expect(await prismadb.crm_Target_Enrichment.findUnique({ where: { id: open.id } })).toMatchObject({ status: "FAILED", error: "The search did not finish. Start it again." });
    expect(await prismadb.crm_Target_Enrichment.findUnique({ where: { id: done.id } })).toMatchObject({ status: "COMPLETED", error: null });
  });

  it("ends as failed for a contact person", async () => {
    const { id } = await prismadb.crm_Target_Contact.create({ data: { targetId: ID, enrichStatus: "RUNNING" } });
    await giveUp(enrichTargetContact, { contactId: id });
    expect((await contactRow())!.enrichStatus).toBe("FAILED");
  });
});
