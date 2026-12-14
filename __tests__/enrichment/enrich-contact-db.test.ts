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
const run = async () => {
  const { id } = await row();
  await job({ event: { data: { contactId: ID, enrichmentId: id, fields: [{ name: "position" }], triggeredBy: USER } } });
  return after(id);
};
const live = async () => {
  const res = await POST(new NextRequest("http://localhost/api/crm/contacts/enrich", { method: "POST", body: JSON.stringify({ contactId: ID, fields: [{ name: "position" }] }) }));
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
  it("has the same limit per user as the agent, counted apart", () => {
    const agent = runEnrichmentAgent as unknown as Job;
    expect(job.config.throttle).toEqual({ limit: 100, period: "1h", key: "event.data.triggeredBy" });
    expect(job.config.concurrency).toEqual({ limit: 5, key: "event.data.triggeredBy" });
    expect([agent.config.throttle, agent.config.concurrency]).toEqual([job.config.throttle, job.config.concurrency]);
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
    prismadb.crm_Contact_Enrichment.createMany({ data: Array.from({ length: count }, () => ({ contactId: ID, status: "COMPLETED" as const, triggeredBy: USER, ...over })) });

  it("stops at 200 searches of the user in an hour, queued ones included, and says so", async () => {
    await used(199);
    const last = await live();
    expect(last.res.status).toBe(200);
    expect(await last.body()).toContain('"complete"');
    const { res, body } = await live();
    expect(res.status).toBe(429);
    expect(JSON.parse(await body())).toEqual({ error: LIMIT });
    expect(search).toHaveBeenCalledTimes(1);
    expect(await prismadb.crm_Contact_Enrichment.count({ where: { contactId: ID } })).toBe(200);
    expect(listErrorText(((key: string) => key) as never, LIMIT)).toBe("errors.enrichmentLimit");
    expect(cz.DataTable.errors.enrichmentLimit).toBeTruthy();
  });

  it("counts neither older searches, other users, nor jobs that searched for nothing", async () => {
    await used(200, { updatedAt: new Date(Date.now() - 61 * 60 * 1000) });
    await used(200, { triggeredBy: OTHER });
    await used(200, { status: "PENDING" });
    await used(200, { status: "SKIPPED" });
    expect((await live()).res.status).toBe(200);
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

  it("frees its place and shows failed when the search fails", async () => {
    search.mockResolvedValue({ status: "error", error: "no credit", enrichments: {} });
    for (let i = 0; i < 6; i++) expect(await (await live()).body()).toContain('"type":"error"');
    expect((await prismadb.crm_Contact_Enrichment.findMany({ where: { contactId: ID } })).map((r) => r.status)).toEqual(Array(6).fill("FAILED"));
  });
});
