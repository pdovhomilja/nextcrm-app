import { AgentOrchestrator } from "@/lib/enrichment/agent-architecture/orchestrator";
import { AgentEnrichmentStrategy } from "@/lib/enrichment/strategies/agent-enrichment-strategy";
import { EnrichmentStrategy } from "@/lib/enrichment/strategies/enrichment-strategy";
import type { EnrichmentField } from "@/lib/enrichment/types";

jest.mock("@/lib/enrichment/services/firecrawl", () => ({
  FirecrawlService: jest.fn(() => ({ scrapeUrl: async () => ({ markdown: "", metadata: {} }), search: async () => [] })),
}));
jest.mock("@/lib/enrichment/services/openai", () => ({
  OpenAIService: jest.fn(() => ({ extractStructuredDataWithCorroboration: async () => ({}), extractStructuredData: async () => ({}) })),
}));

const fields: EnrichmentField[] = [
  { name: "company_name", displayName: "Company", description: "The company name", type: "string", required: false },
];

it.each([
  ["orchestrator", "jane@acme.test", (email: string) => new AgentOrchestrator("fc", "oa").enrichRow({ email }, fields, "email")],
  ["agent strategy", "jane@acme.test", (email: string) => new AgentEnrichmentStrategy("oa", "fc").enrichRow({ email }, fields, "email")],
  ["agent strategy, skipped address", "jane@gmail.com", (email: string) => new AgentEnrichmentStrategy("oa", "fc").enrichRow({ email }, fields, "email")],
  ["simple strategy", "jane@acme.test", (email: string) => new EnrichmentStrategy({ openaiApiKey: "oa", firecrawlApiKey: "fc" }).enrichRow({ email }, fields)],
])("the %s logs its work without the address", async (_name, email, enrich) => {
  const spies = (["log", "warn", "error"] as const).map((level) => jest.spyOn(console, level).mockImplementation(() => {}));

  await enrich(email);

  const logged = spies.flatMap((spy) => spy.mock.calls.map((call) => call.map(String).join(" ")));
  expect(logged.length).toBeGreaterThan(0);
  expect(logged.filter((line) => line.includes(email))).toEqual([]);
});
