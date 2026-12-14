// The queued target job fills what the user ticked, with the agent's answer mocked.
jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: jest.fn((_config: unknown, handler: unknown) => handler) },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn(async () => "sk-test") }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_Target_Enrichment: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn() },
    crm_Targets: { findUnique: jest.fn(), update: jest.fn() },
    crm_Target_Contact: { upsert: jest.fn(), update: jest.fn() },
  },
}));
const agent = jest.fn();
jest.mock("e2b", () => ({
  Sandbox: { create: jest.fn(async () => ({ files: { write: jest.fn() }, commands: { run: agent }, kill: jest.fn(async () => {}) })) },
}));

import { prismadb } from "@/lib/prisma";
import { enrichTarget } from "@/inngest/functions/enrich-target";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const sendEvent = jest.fn();
const run = (names?: string[]) =>
  (enrichTarget as unknown as (ctx: unknown) => Promise<unknown>)({
    event: { data: { targetId: "t1", enrichmentId: "e1", triggeredBy: "u1", fields: names?.map((name) => ({ name })) } },
    step: { run: async (_id: string, fn: () => unknown) => fn(), sendEvent },
  });
const written = () => db.crm_Targets.update.mock.calls[0]?.[0].data;
const finalStatus = () => db.crm_Target_Enrichment.update.mock.calls.at(-1)?.[0].data;
const agentEnv = () => agent.mock.calls[0][1].envs;

const FOUND = {
  company_website: "https://acme.example", industry: "Robotics", employees: "50", city: "Brno", company_phone: "+420 000 000 000",
  social_linkedin: "https://www.linkedin.com/company/acme", social_x: "https://x.com/acme", description: "Makes robots",
};
const EMPTY = { id: "t1", first_name: null, last_name: "Example", email: "a@acme.example", company: "Acme", ...Object.fromEntries(Object.keys(FOUND).map((k) => [k, null])) };

beforeEach(() => {
  jest.clearAllMocks();
  db.crm_Target_Enrichment.findFirst.mockResolvedValue(null);
  db.crm_Targets.findUnique.mockResolvedValue(EMPTY);
  db.crm_Target_Contact.upsert.mockImplementation(async ({ create }: { create: Record<string, unknown> }) => ({ id: "c1", ...create }));
  const contacts = [{ name: "Eva Example", email: null, title: null, linkedinUrl: "https://www.linkedin.com/in/eva", phone: null, source: "enriched" }];
  agent.mockResolvedValue({ exitCode: 0, stderr: "", stdout: JSON.stringify({ target: FOUND, contacts, confidence: {} }) });
});

it("writes only the ticked fields and adds no contacts", async () => {
  await run(["industry", "city"]);
  expect(written()).toEqual({ industry: "Robotics", city: "Brno" });
  expect(db.crm_Target_Contact.upsert).not.toHaveBeenCalled();
  expect(sendEvent).not.toHaveBeenCalled();
  expect(finalStatus()).toEqual({ status: "COMPLETED" });
});

it("keeps a value the target already has, also when its field is ticked", async () => {
  db.crm_Targets.findUnique.mockResolvedValue({ ...EMPTY, industry: "Toys" });
  await run(["industry", "city"]);
  expect(written()).toEqual({ city: "Brno" });
});

it("adds contact people when the user ticked them, and nothing else", async () => {
  await run(["contacts"]);
  expect(db.crm_Target_Contact.upsert).toHaveBeenCalledTimes(1);
  expect(sendEvent).toHaveBeenCalledTimes(1);
  expect(db.crm_Targets.update).not.toHaveBeenCalled();
});

it("fills everything and adds contacts for a run without a choice (the button on a target, older jobs)", async () => {
  await run();
  expect(written()).toEqual(FOUND);
  expect(db.crm_Target_Contact.upsert).toHaveBeenCalledTimes(1);
});

it("fills the ticked part of a job queued with the old list of fields", async () => {
  await run(["position", "company", "social_linkedin", "company_website"]);
  expect(written()).toEqual({ social_linkedin: FOUND.social_linkedin, company_website: FOUND.company_website });
  expect(db.crm_Target_Contact.upsert).not.toHaveBeenCalled();
});

it.each([
  ["no ticked field can be filled", ["position", "company"], EMPTY],
  ["every ticked field already has a value", ["industry"], { ...EMPTY, industry: "Toys" }],
])("does not start the agent when %s", async (_label, names, target) => {
  db.crm_Targets.findUnique.mockResolvedValue(target);
  await run(names);
  expect(agent).not.toHaveBeenCalled();
  expect(finalStatus()).toEqual({ status: "SKIPPED", error: "Nothing to fill: the chosen fields already have a value or cannot be filled" });
});

it("asks the agent only for what is ticked and still empty", async () => {
  db.crm_Targets.findUnique.mockResolvedValue({ ...EMPTY, industry: "Toys" });
  await run(["industry", "city", "position"]);
  expect(agentEnv()).toMatchObject({ WANTED_FIELDS: "city", WANT_CONTACTS: "" });
});

it("counts only a recent run that looked for the same things as recent", async () => {
  await run(["city", "contacts"]);
  expect(db.crm_Target_Enrichment.findFirst.mock.calls[0][0].where).toMatchObject({
    targetId: "t1", status: "COMPLETED", OR: [{ fields: { isEmpty: true } }, { fields: { hasEvery: ["city", "contacts"] } }],
  });
});
