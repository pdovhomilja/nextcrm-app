// Contact enrichment through Firecrawl against a real database: the job and the live search on the contact page.
// Only the search itself, the keys, the session and Inngest are mocked.
jest.mock("@/inngest/client", () => ({
  inngest: { id: "crm", createFunction: jest.fn((config: object, handler: object) => Object.assign(handler, { config })), send: jest.fn(async () => undefined) },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn(async () => "sk-test") }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "e6120000-0000-4000-8000-000000000001" } })) }));
const search = jest.fn();
jest.mock("@/lib/enrichment/strategies/agent-enrichment-strategy", () => ({ AgentEnrichmentStrategy: class { enrichRow = search; } }));

import { NextRequest } from "next/server";
import { prismadb } from "@/lib/prisma";
import { DELETE, POST } from "@/app/api/crm/contacts/enrich/route";
import { enrichContact, enrichContactCancelled } from "@/inngest/functions/enrich-contact";
import { runEnrichmentAgent } from "@/inngest/functions/run-enrichment-agent";
import { crmEnrichmentTools } from "@/lib/mcp/tools/crm-enrichment";
import cz from "@/locales/cz.json";
import { POST as BULK } from "@/app/api/crm/contacts/enrich-bulk/route";
import { endedEnrichment } from "@/lib/enrichment/runs";
import { CONTACT_PRESET_FIELDS } from "@/lib/enrichment/presets/contact-fields";
import { listErrorText } from "@/lib/list-action-error";

const USER = "e6120000-0000-4000-8000-000000000001";
const OTHER = "e6120000-0000-4000-8000-000000000002";
const ID = "e6120000-0000-4000-8000-000000000003";
const FOUND = { status: "completed", enrichments: { position: { value: "CEO" } } };
const FAILED = { status: "FAILED", error: "The search did not finish. Start it again." };
type Job = { (ctx: unknown): Promise<unknown>; config: { onFailure: (ctx: unknown) => Promise<unknown>; triggers: { if?: string }[]; throttle: unknown; concurrency: unknown } };
const job = enrichContact as unknown as Job;
const cancelled = enrichContactCancelled as unknown as Job;

const row = (over: object = {}) => prismadb.crm_Contact_Enrichment.create({ data: { contactId: ID, status: "PENDING", fields: ["position"], triggeredBy: USER, ...over } });
const after = (id: string) => prismadb.crm_Contact_Enrichment.findUnique({ where: { id }, select: { status: true, error: true } });
/** Keeps what a step returned, so a second call of the job is Inngest trying again after a failed step. */
const steps = () => {
  const done = new Map<string, unknown>();
  return {
    run: async (id: string, fn: () => Promise<unknown>) => {
      if (!done.has(id)) done.set(id, JSON.parse(JSON.stringify((await fn()) ?? null)));
      return done.get(id);
    },
  };
};
const run = async (step = steps(), enrichmentId?: string) => {
  const id = enrichmentId ?? (await row()).id;
  await job({ event: { data: { contactId: ID, enrichmentId: id, fields: [{ name: "position" }], triggeredBy: USER } }, step });
  return after(id);
};
const live = async (fields: object[] = [{ name: "position" }]) => {
  const res = await POST(new NextRequest("http://localhost/api/crm/contacts/enrich", { method: "POST", body: JSON.stringify({ contactId: ID, fields }) }));
  return { res, body: () => res.text() };
};
const clean = async () => {
  await prismadb.crm_Contact_Enrichment.deleteMany({ where: { contactId: ID } });
  await prismadb.crm_Contacts.deleteMany({ where: { id: ID } });
  await prismadb.users.deleteMany({ where: { id: { in: [USER, OTHER] } } });
};

beforeEach(async () => {
  jest.clearAllMocks();
  search.mockResolvedValue(FOUND);
  await clean();
  for (const id of [USER, OTHER]) await prismadb.users.create({ data: { id, email: `${id}@example.com`, role: "admin", userStatus: "ACTIVE" } });
  await prismadb.crm_Contacts.create({ data: { id: ID, last_name: "Example", email: "eva@acme.example" } });
});
afterAll(async () => {
  await clean();
  await prismadb.$disconnect();
});

describe("the queued job", () => {
  it("has its own limit per user", () => {
    const agent = runEnrichmentAgent as unknown as Job;
    // Inngest allows twice the limit in the worst hour: 150 here, and 50 live searches make 200.
    expect(job.config.throttle).toEqual({ limit: 75, period: "1h", key: "event.data.triggeredBy" });
    expect(agent.config.throttle).toEqual({ limit: 100, period: "1h", key: "event.data.triggeredBy" });
    for (const { config } of [job, agent]) expect(config.concurrency).toEqual({ limit: 5, key: "event.data.triggeredBy" });
  });

  it("fills the contact", async () => {
    expect((await run())!.status).toBe("COMPLETED");
    expect((await prismadb.crm_Contacts.findUnique({ where: { id: ID } }))!.position).toBe("CEO");
  });

  it.each([
    ["its user was deactivated", () => prismadb.users.update({ where: { id: USER }, data: { userStatus: "INACTIVE" } }), "The user who started this is no longer active"],
    ["the contact was archived", () => prismadb.crm_Contacts.update({ where: { id: ID }, data: { deletedAt: new Date() } }), "Contact was archived"],
  ])("searches for nothing when %s while it waited", async (_label, meanwhile, error) => {
    await meanwhile();
    expect(await run()).toEqual({ status: "SKIPPED", error });
    expect(search).not.toHaveBeenCalled();
  });

  it("pays for one search when two runs for the contact get their turn at once", async () => {
    search.mockImplementation(() => new Promise((found) => setTimeout(() => found(FOUND), 100)));
    // Several rounds: a missing lock does not show in every one.
    for (let round = 1; round <= 5; round++) {
      await prismadb.crm_Contact_Enrichment.deleteMany({ where: { contactId: ID } });
      const ended = await Promise.all([run(), run()]);
      expect(ended.map((r) => r!.status).sort()).toEqual(["COMPLETED", "SKIPPED"]);
      expect(search).toHaveBeenCalledTimes(round);
    }
  });

  it("is skipped while another run searches, but not for a run that died more than an hour ago", async () => {
    const other = await row({ status: "RUNNING" });
    expect(await run()).toEqual({ status: "SKIPPED", error: "The same search is already running" });
    expect(search).not.toHaveBeenCalled();
    await prismadb.crm_Contact_Enrichment.update({ where: { id: other.id }, data: { updatedAt: new Date(Date.now() - 61 * 60 * 1000) } });
    expect((await run())!.status).toBe("COMPLETED");
  });

  it("shows a search that failed as failed, so that it can be started again", async () => {
    search.mockResolvedValueOnce({ status: "error", error: "sk-secret", enrichments: {} });
    expect(await run()).toEqual(FAILED);
    expect((await run())!.status).toBe("COMPLETED");
  });

  it("ends as failed when every attempt breaks or the run is cancelled", async () => {
    const [a, b, done] = await Promise.all([row({ status: "RUNNING" }), row(), row({ status: "COMPLETED" })]);
    const ended = (id: string) => ({ event: { data: { event: { data: { enrichmentId: id } } } } });
    await job.config.onFailure(ended(a.id));
    for (const id of [b.id, done.id]) await cancelled(ended(id));
    expect(await Promise.all([a, b, done].map((r) => after(r.id)))).toEqual([FAILED, FAILED, { status: "COMPLETED", error: null }]);
    expect(cancelled.config.triggers).toEqual([{ event: "inngest/function.cancelled", if: 'event.data.function_id == "crm-enrich-contact"' }]);
  });

  it("searches once when saving fails, and saves that answer on the next try", async () => {
    // PostgreSQL refuses a NUL character, so this try breaks after the position is saved.
    search.mockResolvedValueOnce({ status: "completed", enrichments: { position: { value: "CEO" }, website: { value: "acme.example" + String.fromCharCode(0) } } });
    const { id } = await row();
    const step = steps();
    await expect(run(step, id)).rejects.toThrow();
    const kept = (await step.run("search", async () => null)) as { enrichments: { website: { value: string } } };
    kept.enrichments.website.value = "acme.example";
    expect(await run(step, id)).toEqual({ status: "COMPLETED", error: null });
    expect(search).toHaveBeenCalledTimes(1);
    expect(await prismadb.crm_Contacts.findUnique({ where: { id: ID } })).toMatchObject({ position: "CEO", website: "acme.example" });
  });

  it("keeps a value that somebody typed in during the search", async () => {
    search.mockImplementationOnce(async () => {
      await prismadb.crm_Contacts.update({ where: { id: ID }, data: { position: "Owner" } });
      return { status: "completed", enrichments: { position: { value: "CEO" }, website: { value: "acme.example" } } };
    });
    expect((await run())!.status).toBe("COMPLETED");
    expect(await prismadb.crm_Contacts.findUnique({ where: { id: ID } })).toMatchObject({ position: "Owner", website: "acme.example" });
  });

  it("adds nothing to a contact archived during the search", async () => {
    search.mockImplementationOnce(async () => {
      await prismadb.crm_Contacts.update({ where: { id: ID }, data: { deletedAt: new Date() } });
      return FOUND;
    });
    expect(await run()).toEqual({ status: "SKIPPED", error: "Contact was archived" });
    expect((await prismadb.crm_Contacts.findUnique({ where: { id: ID } }))!.position).toBeNull();
  });

  it("drops the error when a cancelled run still saves its answer", async () => {
    search.mockImplementationOnce(async () => {
      await prismadb.crm_Contact_Enrichment.updateMany({ where: { contactId: ID }, data: FAILED as { status: "FAILED" } });
      return FOUND;
    });
    expect(await run()).toEqual({ status: "COMPLETED", error: null });
  });

  it("waits as pending when it is started over MCP", async () => {
    const tool = crmEnrichmentTools.find((t) => t.name === "crm_enrich_contact")!;
    await (tool.handler as (...args: unknown[]) => Promise<unknown>)({ contactId: ID, fields: [{ name: "position" }] }, USER, { id: USER, role: "admin" });
    expect(await prismadb.crm_Contact_Enrichment.findFirst({ where: { contactId: ID } })).toMatchObject({ status: "PENDING" });
  });
});

describe("the live search on the contact page", () => {
  const LIMIT = "Enrichment limit reached. Try again later.";
  const used = (count: number, over: object = {}) =>
    prismadb.crm_Contact_Enrichment.createMany({ data: Array.from({ length: count }, () => ({ contactId: ID, status: "COMPLETED" as const, triggeredBy: USER, result: { live: true }, ...over })) });

  it("stops at 50 live searches of the user in an hour, failed ones included, and says so", async () => {
    await used(20);
    await used(29, { status: "FAILED" });
    const last = await live();
    expect(last.res.status).toBe(200);
    expect(await last.body()).toContain('"complete"');
    const { res, body } = await live();
    expect(res.status).toBe(429);
    expect(JSON.parse(await body())).toEqual({ error: LIMIT });
    expect(search).toHaveBeenCalledTimes(1);
    expect(await prismadb.crm_Contact_Enrichment.count({ where: { contactId: ID } })).toBe(50);
    expect(listErrorText(((key: string) => key) as never, LIMIT)).toBe("errors.enrichmentLimit");
    expect(cz.DataTable.errors.enrichmentLimit).toBeTruthy();
  });

  it("counts neither older searches, other users, nor the queued jobs, which have their own limit", async () => {
    await used(50, { createdAt: new Date(Date.now() - 61 * 60 * 1000) });
    await used(50, { triggeredBy: OTHER });
    await used(50, { result: { status: "completed", enrichments: {} } });
    await used(50, { status: "RUNNING", result: undefined });
    expect((await live()).res.status).toBe(200);
  });

  it("counts the searches it started itself", async () => {
    await (await live()).body();
    search.mockResolvedValueOnce({ status: "error", error: "no credit", enrichments: {} });
    await (await live()).body();
    expect(await prismadb.crm_Contact_Enrichment.count({ where: { contactId: ID, result: { path: ["live"], equals: true } } })).toBe(2);
  });

  it("runs 5 at once, also when one is cancelled but still searching", async () => {
    let finish = () => {};
    search.mockReturnValue(new Promise((resolve) => { finish = () => resolve(FOUND); }));
    const open = await Promise.all(Array.from({ length: 6 }, live));
    expect(open.map(({ res }) => res.status).sort()).toEqual([200, 200, 200, 200, 200, 429]);
    const running = open.filter(({ res }) => res.status === 200);
    const reader = running[0].res.body!.getReader();
    const { sessionId } = JSON.parse(new TextDecoder().decode((await reader.read()).value).slice(6));
    expect((await DELETE(new NextRequest(`http://localhost/api/crm/contacts/enrich?sessionId=${sessionId}`, { method: "DELETE" }))).status).toBe(200);
    expect((await live()).res.status).toBe(429);
    finish();
    await Promise.all(running.slice(1).map(({ body }) => body()));
    while (!(await reader.read()).done);
    expect((await live()).res.status).toBe(200);
  });

  it("shows a search that a restart of the app cut off as failed", () => {
    const seen = (minutes: number, over: object = {}) =>
      endedEnrichment({ status: "RUNNING", error: null, result: { live: true }, createdAt: new Date(Date.now() - minutes * 60 * 1000), ...over });
    expect(seen(11)).toMatchObject(FAILED);
    expect(seen(5)).toMatchObject({ status: "RUNNING", error: null });
    expect(seen(11, { result: null }).status).toBe("RUNNING"); // a queued job: Inngest ends it
    expect(seen(11, { status: "COMPLETED" }).status).toBe("COMPLETED");
  });

  it("is completed without an error when it was cancelled but its answer still came", async () => {
    let finish = () => {};
    search.mockReturnValue(new Promise((resolve) => { finish = () => resolve(FOUND); }));
    const reader = (await live()).res.body!.getReader();
    const { sessionId } = JSON.parse(new TextDecoder().decode((await reader.read()).value).slice(6));
    await DELETE(new NextRequest(`http://localhost/api/crm/contacts/enrich?sessionId=${sessionId}`, { method: "DELETE" }));
    const rows = () => prismadb.crm_Contact_Enrichment.findMany({ where: { contactId: ID }, select: { status: true, error: true } });
    expect(await rows()).toEqual([{ status: "FAILED", error: "Cancelled by user" }]);
    finish();
    while (!(await reader.read()).done);
    expect(await rows()).toEqual([{ status: "COMPLETED", error: null }]);
  });

  it("frees its place and shows failed when the search fails", async () => {
    search.mockResolvedValue({ status: "error", error: "no credit", enrichments: {} });
    for (let i = 0; i < 6; i++) expect(await (await live()).body()).toContain('"type":"error"');
    expect((await prismadb.crm_Contact_Enrichment.findMany({ where: { contactId: ID } })).map((r) => r.status)).toEqual(Array(6).fill("FAILED"));
  });
});

describe("the fields of one request", () => {
  const some = (count: number, over: object = {}) => Array.from({ length: count }, (_, i) => ({ name: `field_${i}`, description: "Find it", ...over }));
  const REFUSED = "Maximum 30 fields per request, with names up to 100 and descriptions up to 500 characters";
  const tooMuch: [string, object[]][] = [
    ["31 fields", some(31)],
    ["a name over 100 characters", some(1, { name: "n".repeat(101) })],
    ["a description over 500 characters", some(1, { description: "d".repeat(501) })],
  ];
  const tool = (name: string) => crmEnrichmentTools.find((t) => t.name === name)!;
  const bulk = (fields: object[]) =>
    BULK(new NextRequest("http://localhost/api/crm/contacts/enrich-bulk", { method: "POST", body: JSON.stringify({ contactIds: [ID], fields }) }));

  it.each(tooMuch)("%s are refused by both routes and both MCP tools", async (_label, fields) => {
    for (const { status, json } of [(await live(fields)).res, await bulk(fields)].map((res) => ({ status: res.status, json: res.json() }))) {
      expect([status, await json]).toEqual([400, { error: REFUSED }]);
    }
    expect(tool("crm_enrich_contact").schema.safeParse({ contactId: ID, fields }).success).toBe(false);
    expect(tool("crm_enrich_contact_bulk").schema.safeParse({ contactIds: [ID], fields }).success).toBe(false);
    expect(search).not.toHaveBeenCalled();
  });

  it("30 fields pass everywhere, as do all fields the app offers", async () => {
    for (const fields of [some(30), CONTACT_PRESET_FIELDS.map(({ labelKey: _, ...field }) => field)]) {
      expect((await live(fields)).res.status).toBe(200);
      expect((await bulk(fields)).status).toBe(200);
    }
    expect(tool("crm_enrich_contact").schema.safeParse({ contactId: ID, fields: some(30) }).success).toBe(true);
    expect(tool("crm_enrich_contact_bulk").schema.safeParse({ contactIds: [ID], fields: some(30) }).success).toBe(true);
  });

  it("says why in the user's language", () => {
    expect(listErrorText(((key: string) => key) as never, REFUSED)).toBe("errors.enrichmentFields");
    expect(cz.DataTable.errors.enrichmentFields).toContain("30");
  });
});
