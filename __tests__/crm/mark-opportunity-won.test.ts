/**
 * "Mark as won" from the click to the reports. The real server actions, permission checks, opportunity service, report
 * functions and background jobs run on one in-memory table. Its `where` matcher throws on a condition it does not know,
 * so a changed query fails here instead of matching everything. Expected figures are worked out by hand.
 */
type Row = Record<string, unknown>;
const mockDeals: Row[] = [];
const mockUsers: Row[] = [];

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
    if (key === "OR") return (cond as Row[]).some((c) => mockMatches(row, c));
    if (!(key in row)) throw new Error(`unknown field ${key}`);
    return key === "assigned_sales_stage" ? mockMatches(row[key] as Row, cond as Row) : mockCondition(row[key], cond);
  });
const mockFind = (where: Row) => mockDeals.filter((d) => mockMatches(d, where));
// Copies, as a database returns: a row read before an update must not change with it.
const mockFirst = async ({ where }: { where: Row }) => {
  const row = mockFind(where)[0];
  return row ? { ...row } : null;
};

jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: (_config: unknown, handler: unknown) => handler, send: jest.fn(async () => undefined) },
}));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/sendmail", () => ({ __esModule: true, default: jest.fn(async () => undefined) }));
jest.mock("@/lib/prisma", () => {
  const none = { count: async () => 0 };
  return {
    prismadb: {
      crm_Opportunities: {
        findMany: async ({ where }: { where: Row }) => mockFind(where).map((d) => ({ ...d })),
        findFirst: mockFirst,
        findUnique: mockFirst,
        count: async ({ where }: { where: Row }) => mockFind(where).length,
        update: async ({ where, data }: { where: Row; data: Row }) => {
          const row = mockFind(where)[0];
          if (!row) throw Object.assign(new Error("No record was found for an update."), { code: "P2025" });
          Object.entries(data).forEach(([k, v]) => { if (v !== undefined) row[k] = v; });
          return { ...row };
        },
      },
      crm_Opportunities_Sales_Stages: { findUnique: async ({ where }: { where: Row }) => ({ id: where.id, stage_kind: where.id }) },
      crm_Activities: { findFirst: async () => null },
      crm_Leads: { count: async ({ where }: { where: Row }) => (where.converted_opportunity_id ? 0 : 4) },
      users: { ...none, findUnique: async ({ where }: { where: Row }) => mockUsers.find((u) => u.id === where.id) ?? null },
      crm_Contacts: none, tasks: none, crm_campaign_sends: none, crm_Accounts: none, crm_Contracts: none,
      exchangeRate: { findMany: async () => [{ fromCurrency: "USD", toCurrency: "EUR", rate: "0.5" }] },
    },
  };
});
jest.mock("@/lib/audit-log", () => ({ ...jest.requireActual("@/lib/audit-log"), writeAuditLog: jest.fn() }));
jest.mock("@/lib/deliver", () => ({ deliver: jest.fn() }));
jest.mock("@/lib/crm/auto-task", () => ({ createAutoTask: jest.fn(async () => ({ id: "task" })) }));
jest.mock("@/lib/crm/funnel-settings", () => {
  const { DEFAULT_FUNNEL_SETTINGS } = jest.requireActual("@/lib/crm/funnel-timers");
  return { getFunnelSettings: async () => DEFAULT_FUNNEL_SETTINGS };
});

import { inngest } from "@/inngest/client";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { writeAuditLog } from "@/lib/audit-log";
import { createAutoTask } from "@/lib/crm/auto-task";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { markOpportunityWon } from "@/actions/crm/opportunities/mark-opportunity-won";
import * as svc from "@/lib/crm/opportunities/service";
import { updateOpportunity } from "@/actions/crm/opportunities/update-opportunity";
import { setInactiveOpportunity } from "@/actions/crm/opportunity/dashboard/set-inactive";
import { getAvgDealSize, getPipelineValue, getRevenue, getSalesCycleLength, getWinLossRate } from "@/actions/reports/sales";
import { getDashboardKPIs } from "@/actions/reports/dashboard";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import { killRule } from "@/inngest/functions/crm/kill-rule";
import { careTasks } from "@/inngest/functions/crm/care-tasks";
import { qualifiedCadence } from "@/inngest/functions/crm/qualified-cadence";

const DAY = 24 * 60 * 60 * 1000;
// 00:30 on 22 December in Prague (UTC+1), still 21 December in UTC.
const NOW = new Date("2026-12-21T23:30:00Z");
const EXPECTED_CLOSE = new Date("2027-03-31T10:00:00Z");
const range = (from: string, to: string) => parseSearchParamsToFilters(new URLSearchParams({ from, to }));
const december = range("2026-12-01", "2026-12-31");

const deal = (id: string, budget: number, extra: Row = {}): Row => ({
  id, name: id, budget, status: "ACTIVE", currency: "EUR", snapshot_rate: null, deletedAt: null, contact: null, account: null,
  campaign: null, assigned_to: "rep", createdBy: "rep", updatedBy: "rep", approval_status: "NONE", sales_stage: "care",
  created_on: new Date(NOW.getTime() - 10 * DAY), close_date: EXPECTED_CLOSE, stage_entered_at: new Date(NOW.getTime() - 5 * DAY),
  assigned_sales_stage: { stage_kind: "care" }, ...extra,
});
const stored = (id: string) => mockDeals.find((d) => d.id === id)!;
const signIn = (id: string) => (getSession as jest.Mock).mockResolvedValue({ user: { id } });
const audits = () => (writeAuditLog as jest.Mock).mock.calls.map(([p]) => p);
const kpi = async (label: string, filters = december) => (await getDashboardKPIs(filters, "EUR")).find((k) => k.label === label)!;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "queueMicrotask", "setImmediate", "setTimeout"] });
  jest.clearAllMocks();
  mockDeals.length = 0;
  mockUsers.length = 0;
  for (const [id, role] of [["rep", "user"], ["colleague", "user"], ["boss", "manager"], ["partner", "partner"]]) {
    mockUsers.push({ id, role, userStatus: "ACTIVE", email: null });
  }
  signIn("rep");
});
afterEach(() => jest.useRealTimers());

describe("the action", () => {
  it("writes CLOSED and today's date, and keeps the expected close date in the audit log", async () => {
    mockDeals.push(deal("d", 30000));
    expect(await markOpportunityWon("d")).toEqual({ success: true });

    expect(stored("d")).toEqual({ ...deal("d", 30000), status: "CLOSED", close_date: NOW });
    expect(formatInAppTimeZone(stored("d").close_date as Date, "YYYY-MM-DD")).toBe("2026-12-22");
    expect(audits()).toEqual([{
      entityType: "opportunity", entityId: "d", action: "updated", userId: "rep",
      changes: [
        { field: "status", old: "ACTIVE", new: "CLOSED" },
        { field: "close_date", old: "2027-03-31T10:00:00.000Z", new: "2026-12-21T23:30:00.000Z" },
      ],
    }]);
    expect((inngest.send as jest.Mock).mock.calls).toEqual([[{ name: "crm/opportunity.saved", data: { record_id: "d" } }]]);
  });

  it.each([
    ["the deal does not exist", "rep", "missing", {}],
    ["the deal belongs to someone else", "colleague", "d", {}],
    ["the deal is deleted", "boss", "d", { deletedAt: new Date(0) }],
  ])("is refused when %s", async (_name, user, id, extra) => {
    mockDeals.push(deal("d", 30000, extra));
    signIn(user);
    expect(await markOpportunityWon(id)).toEqual({ error: "Forbidden" });
    expect(stored("d")).toEqual(deal("d", 30000, extra));
    expect(audits()).toEqual([]);
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("is refused without a session and for a partner, like marking a deal lost", async () => {
    mockDeals.push(deal("d", 30000, { assigned_to: "partner", createdBy: "partner" }));
    signIn("partner");
    expect(await markOpportunityWon("d")).toEqual({ error: "Unauthorized" });
    expect(await setInactiveOpportunity("d")).toEqual({ error: "Unauthenticated" });
    await expect(svc.markOpportunityWon({ id: "partner", role: "partner" }, "d")).rejects.toMatchObject({ code: "forbidden" });
    (getSession as jest.Mock).mockResolvedValue(null);
    expect(await markOpportunityWon("d")).toEqual({ error: "Unauthorized" });
    expect(stored("d").status).toBe("ACTIVE");
  });

  it("needs an id", async () => {
    expect(await markOpportunityWon("")).toEqual({ error: "id is required" });
  });

  it("a manager may mark a colleague's deal", async () => {
    mockDeals.push(deal("d", 30000));
    signIn("boss");
    expect(await markOpportunityWon("d")).toEqual({ success: true });
    expect(stored("d").updatedBy).toBe("boss");
  });

  it("a double click counts once", async () => {
    mockDeals.push(deal("d", 30000));
    expect(await Promise.all([markOpportunityWon("d"), markOpportunityWon("d")])).toEqual([{ success: true }, { success: true }]);
    expect(audits()).toHaveLength(1);
  });

  it("a deal won earlier keeps its date", async () => {
    const wonOn = new Date("2026-12-01T09:00:00Z");
    mockDeals.push(deal("d", 30000, { status: "CLOSED", close_date: wonOn }));
    expect(await markOpportunityWon("d")).toEqual({ success: true });
    expect(stored("d").close_date).toEqual(wonOn);
    expect(audits()).toEqual([]);
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it.each(["INACTIVE", "PENDING"])("a deal with status %s is not turned into a won one", async (status) => {
    mockDeals.push(deal("d", 30000, { status }));
    expect(await markOpportunityWon("d")).toEqual({ error: "Only an active deal can be marked as won." });
    expect(stored("d")).toEqual(deal("d", 30000, { status }));
    expect(audits()).toEqual([]);
  });

  const quoteNotApproved = "A deal cannot be marked as won while its quote is waiting for approval or was rejected.";

  it.each(["NONE", "APPROVED"])("a deal with approval status %s can be won", async (approval_status) => {
    mockDeals.push(deal("d", 30000, { approval_status }));
    expect(await markOpportunityWon("d")).toEqual({ success: true });
    expect(stored("d")).toMatchObject({ status: "CLOSED", approval_status });
    expect(await getRevenue(december, "EUR")).toBe(30000);
  });

  // A manager may approve quotes, but marking the deal as won does not approve it.
  it.each([["PENDING", "rep"], ["REJECTED", "rep"], ["PENDING", "boss"], ["REJECTED", "boss"]])(
    "a deal with approval status %s cannot be won by %s",
    async (approval_status, user) => {
      mockDeals.push(deal("d", 30000, { approval_status }));
      signIn(user);
      expect(await markOpportunityWon("d")).toEqual({ error: quoteNotApproved });
      expect(stored("d")).toEqual(deal("d", 30000, { approval_status }));
      expect(await getRevenue(december, "EUR")).toBe(0);
      expect(audits()).toEqual([]);
      expect(inngest.send).not.toHaveBeenCalled();
    },
  );

  it("an approval request that arrives between the read and the write stops it", async () => {
    mockDeals.push(deal("d", 30000));
    const read = jest.spyOn(prismadb.crm_Opportunities, "findUnique").mockImplementationOnce((async () => {
      const before = { ...stored("d") };
      stored("d").approval_status = "PENDING";
      return before;
    }) as never);
    expect(await markOpportunityWon("d")).toEqual({ error: quoteNotApproved });
    expect(read).toHaveBeenCalledTimes(2);
    expect(stored("d")).toEqual(deal("d", 30000, { approval_status: "PENDING" }));
    expect(audits()).toEqual([]);
    read.mockRestore();
  });

  it("a deal lost while its quote was waiting gives the reason that lasts: it is not active", async () => {
    mockDeals.push(deal("d", 30000, { status: "INACTIVE", approval_status: "PENDING" }));
    expect(await markOpportunityWon("d")).toEqual({ error: "Only an active deal can be marked as won." });
  });
});

describe("the reports", () => {
  it("won 30,000, lost 50,000, open 20,000: revenue 30,000, 1 of 2 won, pipeline 20,000", async () => {
    mockDeals.push(deal("won", 30000), deal("lost", 50000), deal("open", 20000));
    expect(await getRevenue(december, "EUR")).toBe(0);
    expect(await getPipelineValue(december, "EUR")).toBe(100000);

    await markOpportunityWon("won");
    await setInactiveOpportunity("lost");

    expect(await getRevenue(december, "EUR")).toBe(30000);
    expect(await getWinLossRate(december)).toEqual({ won: 1, total: 2, rate: 50 });
    expect(await getPipelineValue(december, "EUR")).toBe(20000);
    expect(await getAvgDealSize(december, "EUR")).toBe(30000);
    // Created ten days before it was won. With the expected close date it would be 109 days.
    expect(await getSalesCycleLength(december)).toBe(10);
    expect((await kpi("totalRevenue")).value).toBe(30000);
    expect((await kpi("pipelineValue")).value).toBe(20000);
    expect((await kpi("conversionRate")).value).toBe(0); // 4 new leads, none converted: a won deal alone is no conversion
  });

  it("converts the budget as before", async () => {
    mockDeals.push(deal("usd", 30000, { currency: "USD" }));
    await markOpportunityWon("usd");
    expect(await getRevenue(december, "EUR")).toBe(15000);
    expect(stored("usd")).toMatchObject({ budget: 30000, currency: "USD", snapshot_rate: null });
  });

  it("a won deal without an amount counts as won but does not lower the average deal size", async () => {
    mockDeals.push(deal("paid", 30000), deal("noAmount", 0));
    await markOpportunityWon("paid");
    await markOpportunityWon("noAmount");
    expect(await getWinLossRate(december)).toEqual({ won: 2, total: 2, rate: 100 });
    expect(await getRevenue(december, "EUR")).toBe(30000);
    expect(await getAvgDealSize(december, "EUR")).toBe(30000);
  });

  it("the average is 0 when no won deal has an amount", async () => {
    mockDeals.push(deal("noAmount", 0));
    await markOpportunityWon("noAmount");
    expect(await getAvgDealSize(december, "EUR")).toBe(0);
  });

  it("a deal is counted in the period it was created in, by the app's day, whenever it is won", async () => {
    // 00:30 on 1 November in Prague, still 31 October in UTC.
    mockDeals.push(deal("d", 30000, { created_on: new Date("2026-10-31T23:30:00Z") }));
    await markOpportunityWon("d");
    expect(await getRevenue(range("2026-10-01", "2026-10-31"), "EUR")).toBe(0);
    expect(await getRevenue(range("2026-11-01", "2026-11-30"), "EUR")).toBe(30000);
    expect(await getRevenue(december, "EUR")).toBe(0);
    expect(await kpi("totalRevenue")).toMatchObject({ value: 0, previousValue: 30000 });
  });

  it("a reopened deal leaves the won figures and can be won again", async () => {
    mockDeals.push(deal("d", 30000));
    await markOpportunityWon("d");
    expect(await updateOpportunity({ id: "d", name: "d", close_date: EXPECTED_CLOSE })).not.toHaveProperty("error");
    expect(stored("d")).toMatchObject({ status: "ACTIVE", close_date: EXPECTED_CLOSE });
    expect(await getRevenue(december, "EUR")).toBe(0);
    expect(await getWinLossRate(december)).toEqual({ won: 0, total: 0, rate: 0 });
    expect(await getPipelineValue(december, "EUR")).toBe(30000);

    await markOpportunityWon("d");
    expect(await getRevenue(december, "EUR")).toBe(30000);
  });
});

describe("the background jobs", () => {
  const step = {
    run: async (_id: string, fn: () => unknown) => JSON.parse(JSON.stringify((await fn()) ?? null)),
    sleepUntil: async () => undefined,
  };
  const run = (job: unknown, to_stage?: string) =>
    (job as (ctx: unknown) => Promise<unknown>)({ step, event: { ts: NOW.getTime(), data: { record_id: "d", to_stage } } });
  const silent = (kind: string) =>
    deal("d", 30000, { sales_stage: kind, assigned_sales_stage: { stage_kind: kind }, stage_entered_at: new Date(NOW.getTime() - 46 * DAY) });

  it("the kill rule leaves a won deal alone", async () => {
    mockDeals.push(silent("qualified"));
    await markOpportunityWon("d");
    const won = { ...stored("d") };
    expect(await run(killRule)).toEqual({ checked: 0, closed: 0 });
    expect(stored("d")).toEqual(won);
  });

  it.each([["follow-up", qualifiedCadence, "qualified"], ["care", careTasks, "care"]])(
    "no %s tasks for a won deal, but for an open one",
    async (_name, job, kind) => {
      mockDeals.push(silent(kind));
      expect(await run(job, kind)).not.toEqual({ created: 0 });
      expect(createAutoTask).toHaveBeenCalled();
      (createAutoTask as jest.Mock).mockClear();

      await markOpportunityWon("d");
      expect(await run(job, kind)).toEqual({ created: 0 });
      expect(createAutoTask).not.toHaveBeenCalled();
    },
  );
});
