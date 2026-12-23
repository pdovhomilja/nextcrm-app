// A plugin writes deals directly, not through the opportunity service. A move to another stage must record the day here too,
// or the days in stage keep counting from the previous stage.
const delegate = { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() };
jest.mock("@/lib/prisma", () => ({ prismadb: { crm_Opportunities: delegate, crm_Accounts: delegate } }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn().mockResolvedValue(undefined) } }));
jest.mock("@/lib/audit-log", () => ({ ...jest.requireActual("@/lib/audit-log"), writeAuditLog: jest.fn() }));

import { createDataApi } from "@/lib/plugins/data-api";

const NOW = new Date("2026-12-23T08:00:00Z");
const api = createDataApi("demo", ["opportunities:write", "accounts:write"]);
const written = async (data: Record<string, unknown>) => {
  await api.opportunities.update("o1", data);
  return delegate.update.mock.calls[0][0];
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
  delegate.findUnique.mockResolvedValue({ id: "o1", sales_stage: "s1", stage_entered_at: new Date("2026-12-01T08:00:00Z") });
  delegate.update.mockResolvedValue({ id: "o1" });
});
afterEach(() => { jest.useRealTimers(); });

it("records the day when a plugin moves a deal to another stage", async () => {
  expect(await written({ sales_stage: "s2", name: "Deal" })).toEqual({ where: { id: "o1" }, data: { sales_stage: "s2", name: "Deal", stage_entered_at: NOW } });
});

it("records the day when the deal had no stage", async () => {
  delegate.findUnique.mockResolvedValue({ id: "o1", sales_stage: null });
  expect((await written({ sales_stage: "s2" })).data).toEqual({ sales_stage: "s2", stage_entered_at: NOW });
});

it.each([
  ["re-sends the current stage", { sales_stage: "s1", name: "Deal" }],
  ["does not send a stage", { name: "Deal" }],
  ["clears the stage", { sales_stage: null }],
  ["sends its own day", { sales_stage: "s2", stage_entered_at: new Date("2026-12-10T08:00:00Z") }],
])("writes what the plugin sent when it %s", async (_name, data) => {
  expect((await written(data)).data).toEqual(data);
});

it("leaves other records alone", async () => {
  await api.accounts.update("a1", { sales_stage: "s2" });
  expect(delegate.update.mock.calls[0][0].data).toEqual({ sales_stage: "s2" });
});
