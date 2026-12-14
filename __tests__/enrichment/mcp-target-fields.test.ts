// The MCP target tools accept only the names the target job knows.
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
jest.mock("@/lib/prisma", () => ({ prismadb: {} }));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn() }));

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
