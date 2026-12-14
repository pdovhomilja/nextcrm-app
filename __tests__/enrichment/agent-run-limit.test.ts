// Both target jobs pay for the agent through one function, which carries the limit per user.
const configs: Record<string, unknown>[] = [];
jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: (config: Record<string, unknown>, handler: object) => { configs.push(config); return Object.assign(handler, { config }); } },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn(async () => "sk-test") }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_Target_Enrichment: { update: jest.fn(), findFirst: jest.fn(async () => null), findUnique: jest.fn(async () => null) },
    crm_Targets: { findUnique: jest.fn(async () => ({ id: "t1", company: "Acme", email: null, industry: "Toys", city: null })), findFirst: jest.fn(async () => ({ company: "Acme", email: null, industry: "Toys", city: null })), updateMany: jest.fn() },
    crm_Target_Contact: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn(async () => ({ count: 1 })) },
  },
}));
jest.mock("e2b", () => ({ Sandbox: { create: jest.fn() } }));

import { prismadb } from "@/lib/prisma";
import { enrichTarget } from "@/inngest/functions/enrich-target";
import { enrichTargetContact } from "@/inngest/functions/enrich-target-contact";

const invoke = jest.fn(async (..._args: unknown[]) => ({ stopped: "SKIPPED", reason: "" }));
const start = (job: unknown, data: object) =>
  (job as (ctx: unknown) => Promise<unknown>)({ event: { data: { triggeredBy: "u1", ...data } }, step: { run: (_id: string, fn: () => unknown) => fn(), sendEvent: jest.fn(), invoke } });
const contact = (over: object) => (prismadb.crm_Target_Contact.findUnique as jest.Mock).mockResolvedValue({
  id: "c1", name: "Eva", email: null, title: null, linkedinUrl: null, phone: null, target: { id: "t1", company: "Acme", company_website: null, email: null }, ...over,
});
type Call = { function: { config: Record<string, unknown> }; data: Record<string, unknown> };
const paid = () => invoke.mock.calls.map((c) => c[1] as Call);

beforeEach(() => invoke.mockClear());

it("counts both jobs together, per user", async () => {
  contact({});
  await start(enrichTarget, { targetId: "t1", enrichmentId: "e1", fields: [{ name: "city" }] });
  await start(enrichTargetContact, { contactId: "c1" });
  const [a, b] = paid();
  expect(a.function).toBe(b.function);
  expect(a.function.config).toMatchObject({
    throttle: { limit: 100, period: "1h", key: "event.data.triggeredBy" },
    concurrency: { limit: 5, key: "event.data.triggeredBy" },
  });
  expect([a.data.triggeredBy, b.data.triggeredBy]).toEqual(["u1", "u1"]);
  expect(JSON.stringify([a.data, b.data])).not.toContain("sk-test");
});

it("a job that is skipped takes nothing from the limit", async () => {
  contact({ title: "CEO", linkedinUrl: "https://www.linkedin.com/in/eva" });
  await start(enrichTarget, { targetId: "t1", enrichmentId: "e1", fields: [{ name: "industry" }] });
  await start(enrichTargetContact, { contactId: "c1" });
  expect(invoke).not.toHaveBeenCalled();
});

it("the jobs themselves have no limit", () => {
  expect(configs.filter((c) => c.throttle || c.concurrency).map((c) => c.id)).toEqual(["run-enrichment-agent"]);
});
