// The MCP target tools accept only the names the target job knows.
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
const create = jest.fn(async (_args: { data: object }) => ({ id: "e1" }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_Targets: { findUnique: async () => ({ id: "t1", email: "a@acme.example" }), findFirst: async () => ({ id: "t1" }) },
    crm_Target_Enrichment: { create: (args: { data: object }) => create(args) },
  },
}));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn() }));
jest.mock("@/lib/enrichment/target-enrichment-keys", () => ({ missingTargetEnrichmentKey: async () => null }));

import { crmEnrichmentTools } from "@/lib/mcp/tools/crm-enrichment";

const ID = "e6090000-0000-4000-8000-000000000001";
const accepts = (tool: string, ids: object, name: string) =>
  crmEnrichmentTools.find((t) => t.name === tool)!.schema.safeParse({ ...ids, fields: [{ name }] }).success;

describe.each([
  ["crm_enrich_target", { targetId: ID }],
  ["crm_enrich_target_bulk", { targetIds: [ID] }],
])("%s", (tool, ids) => {
  it.each([
    ["company_website", true], ["social_linkedin", true], ["social_x", true], ["industry", true], ["description", true],
    ["employees", true], ["city", true], ["company_phone", true], ["contacts", true],
    ["position", false], ["indutsry", false], ["", false],
  ])("field %j accepted: %s", (name, ok) => {
    expect(accepts(tool, ids, name)).toBe(ok);
  });
});

it("a target started over MCP waits as pending", async () => {
  const tool = crmEnrichmentTools.find((t) => t.name === "crm_enrich_target")!;
  const answer = await (tool.handler as (...args: unknown[]) => Promise<unknown>)({ targetId: ID, fields: [{ name: "city" }] }, "u1", { id: "u1", role: "admin" });
  expect(create.mock.calls[0][0].data).toMatchObject({ status: "PENDING" });
  expect(JSON.stringify(answer)).toContain("PENDING");
});
