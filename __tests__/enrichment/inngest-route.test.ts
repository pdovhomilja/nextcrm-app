// A job invokes the paid run by name: unless the route serves it, every enrichment of a target fails.
process.env.INNGEST_ID ??= "test";
const serve = jest.fn((_options: { functions: unknown[] }) => ({}));
jest.mock("inngest/next", () => ({ serve: (options: { functions: unknown[] }) => serve(options) }));
jest.mock("@/lib/auth", () => ({ auth: {} }));

import "@/app/api/inngest/route";
import { enrichTarget } from "@/inngest/functions/enrich-target";
import { enrichTargetContact } from "@/inngest/functions/enrich-target-contact";
import { runEnrichmentAgent } from "@/inngest/functions/run-enrichment-agent";

it("serves both target jobs and the paid run they invoke", () => {
  expect(serve.mock.calls[0][0].functions).toEqual(expect.arrayContaining([enrichTarget, enrichTargetContact, runEnrichmentAgent]));
});
