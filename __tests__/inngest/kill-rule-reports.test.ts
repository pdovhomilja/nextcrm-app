/**
 * A deal the kill rule gives up on is lost, so the reports must not count it as won. The real kill rule and the
 * real reports run on one in-memory table. Its `where` matcher throws on a condition it does not know, so a changed
 * query fails here instead of matching everything.
 */
type Row = Record<string, unknown>;
const mockDeals: Row[] = [];

const mockCondition = (value: unknown, cond: unknown): boolean => {
  if (cond === null || typeof cond !== "object") return value === cond;
  return Object.entries(cond).every(([op, x]) => {
    if (op === "in") return (x as unknown[]).includes(value);
    if (op === "not" && x === null) return value !== null;
    if (op === "gte") return (value as Date) >= x;
    if (op === "lte") return (value as Date) <= x;
    throw new Error(`unknown operator ${op}`);
  });
};
const mockMatches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (!(key in row)) throw new Error(`unknown field ${key}`);
    return key === "assigned_sales_stage" ? mockMatches(row[key] as Row, cond as Row) : mockCondition(row[key], cond);
  });
const mockFind = (where: Row) => mockDeals.filter((d) => mockMatches(d, where));

jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: (_config: unknown, handler: unknown) => handler },
}));
jest.mock("@/lib/prisma", () => {
  const none = { count: async () => 0 };
  return {
    prismadb: {
      crm_Opportunities: {
        findMany: async ({ where }: { where: Row }) => mockFind(where),
        count: async ({ where }: { where: Row }) => mockFind(where).length,
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const row = mockFind(where)[0];
          if (!row) throw Object.assign(new Error("No record was found for an update."), { code: "P2025" });
          return Object.assign(row, data);
        },
      },
      crm_Activities: { findFirst: async () => null },
      crm_Leads: { count: async ({ where }: { where: Row }) => (where.converted_opportunity_id ? 0 : 4) },
      crm_Contacts: none, users: none, tasks: none, crm_campaign_sends: none, crm_Accounts: none, crm_Contracts: none,
      exchangeRate: { findMany: async () => [] },
    },
  };
});
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn() }));
jest.mock("@/lib/deliver", () => ({ deliver: jest.fn() }));
jest.mock("@/lib/crm/funnel-settings", () => ({ getFunnelSettings: async () => ({ killAfterDays: 45 }) }));

import { killRule } from "@/inngest/functions/crm/kill-rule";
import { writeAuditLog } from "@/lib/audit-log";
import { deliver } from "@/lib/deliver";
import { getAvgDealSize, getPipelineValue, getRevenue, getSalesCycleLength, getWinLossRate } from "@/actions/reports/sales";
import { getDashboardKPIs } from "@/actions/reports/dashboard";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const daysAgo = (n: number) => new Date(now - n * DAY);
const filters = { dateFrom: daysAgo(90), dateTo: new Date(now) };

const deal = (id: string, budget: number, status: string, silentDays: number): Row => ({
  id, name: id, budget, status, currency: "EUR", deletedAt: null, contact: null, account: null, assigned_to: null,
  created_on: daysAgo(60), close_date: daysAgo(40), stage_entered_at: daysAgo(silentDays),
  assigned_sales_stage: { stage_kind: "qualified" },
});
const statusOf = (id: string) => mockDeals.find((d) => d.id === id)?.status;

const step = { run: async (_id: string, fn: () => unknown) => JSON.parse(JSON.stringify(await fn())) };
const runKillRule = () => (killRule as unknown as (ctx: { step: unknown }) => Promise<unknown>)({ step });
const kpi = async (label: string) => (await getDashboardKPIs(filters, "EUR")).find((k) => k.label === label)?.value;

beforeEach(() => {
  mockDeals.length = 0;
  jest.clearAllMocks();
});

it("counts a killed deal as lost, not as revenue", async () => {
  mockDeals.push(deal("silent", 50000, "ACTIVE", 46));
  expect(await runKillRule()).toEqual({ checked: 1, closed: 1 });

  expect(await getRevenue(filters, "EUR")).toBe(0);
  expect(await getWinLossRate(filters)).toEqual({ won: 0, total: 1, rate: 0 });
  expect(await getAvgDealSize(filters, "EUR")).toBe(0);
  expect(await getSalesCycleLength(filters)).toBe(0);
  expect(await getPipelineValue(filters, "EUR")).toBe(0);
  expect(await kpi("totalRevenue")).toBe(0);
  expect(await kpi("conversionRate")).toBe(0);
});

it("gives the deal the status of the board's Lost column and audits the same status", async () => {
  mockDeals.push(deal("silent", 50000, "ACTIVE", 46));
  await runKillRule();

  expect(statusOf("silent")).toBe("INACTIVE");
  expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    entityId: "silent",
    changes: [
      { field: "status", old: "ACTIVE", new: "INACTIVE" },
      { field: "close_reason", old: null, new: "45-day kill rule" },
    ],
  }));
});

it("does not pick up a killed deal again the next day", async () => {
  mockDeals.push(deal("silent", 50000, "ACTIVE", 46));
  await runKillRule();
  expect(await runKillRule()).toEqual({ checked: 0, closed: 0 });
  expect(writeAuditLog).toHaveBeenCalledTimes(1);
});

it("still counts a closed deal as won, next to a killed one and an open one", async () => {
  mockDeals.push(deal("won", 30000, "CLOSED", 46), deal("silent", 50000, "ACTIVE", 46), deal("open", 20000, "ACTIVE", 44));
  expect(await runKillRule()).toEqual({ checked: 2, closed: 1 });

  expect([statusOf("won"), statusOf("open")]).toEqual(["CLOSED", "ACTIVE"]);
  expect(await getRevenue(filters, "EUR")).toBe(30000);
  expect(await getWinLossRate(filters)).toEqual({ won: 1, total: 2, rate: 50 });
  expect(await getAvgDealSize(filters, "EUR")).toBe(30000);
  expect(await getSalesCycleLength(filters)).toBe(20);
  expect(await getPipelineValue(filters, "EUR")).toBe(20000);
  expect(await kpi("totalRevenue")).toBe(30000);
  expect(await kpi("conversionRate")).toBe(0); // 4 new leads, none converted: a won deal alone is no conversion
});

it.each([
  ["won", { status: "CLOSED" }],
  ["deleted", { deletedAt: new Date(0) }],
])("leaves a deal alone that is %s while the rule runs", async (_name, change) => {
  mockDeals.push({ ...deal("silent", 50000, "ACTIVE", 46), assigned_to: "rep" });
  const changeAfterRead = {
    run: async (id: string, fn: () => unknown) => {
      if (id.startsWith("check-")) Object.assign(mockDeals[0], change);
      return step.run(id, fn);
    },
  };
  const result = await (killRule as unknown as (ctx: { step: unknown }) => Promise<unknown>)({ step: changeAfterRead });
  expect(result).toEqual({ checked: 1, closed: 0 });
  expect(mockDeals[0]).toMatchObject({ status: "ACTIVE", ...change });
  expect(writeAuditLog).not.toHaveBeenCalled();
  expect(deliver).not.toHaveBeenCalled();
});
