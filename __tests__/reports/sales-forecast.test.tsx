/**
 * The forecast on the sales report: open deals by the month they are expected to close in. The real report functions,
 * permission check and page run on one in-memory table, with figures worked out by hand. The `where` matcher throws on
 * a condition it does not know, so a changed query fails here instead of matching everything.
 */
type Row = Record<string, unknown>;
const mockDeals: Row[] = [];
const mockQueries: Row[] = [];
let mockRole = "manager";
let mockLocale = "en";

const mockCondition = (value: unknown, cond: unknown): boolean => {
  if (cond === null || typeof cond !== "object") return value === cond;
  return Object.entries(cond).every(([op, x]) => {
    if (op === "gte") return (value as Date) >= x;
    if (op === "lte") return (value as Date) <= x;
    if (op === "in") return (x as unknown[]).includes(value);
    if (op === "not" && x === null) return value !== null;
    throw new Error(`unknown operator ${op}`);
  });
};
const mockMatches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return (cond as Row[]).some((c) => mockMatches(row, c));
    if (!(key in row)) throw new Error(`unknown field ${key}`);
    return mockCondition(row[key], cond);
  });
const mockFind = ({ where }: { where: Row }) => {
  mockQueries.push(where);
  return mockDeals.filter((d) => mockMatches(d, where));
};

jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_Opportunities: { findMany: async (q: { where: Row }) => mockFind(q), count: async (q: { where: Row }) => mockFind(q).length },
    // One USD is 0.5 EUR. There is no rate for GBP.
    exchangeRate: { findMany: async () => [{ fromCurrency: "USD", toCurrency: "EUR", rate: "0.5" }] },
    crm_SystemSettings: { findUnique: async () => ({ value: "EUR" }) },
    users: { findUnique: async () => ({ id: "rep", role: mockRole }) },
  },
}));
jest.mock("@/lib/auth-server", () => ({ getSession: async () => ({ user: { id: "rep" } }) }));
jest.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
jest.mock("next-intl/server", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  return {
    getLocale: async () => mockLocale,
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: mockLocale, messages: jest.requireActual(`@/locales/${mockLocale}.json`), namespace }),
  };
});
jest.mock("@/components/reports/ReportPageLayout", () => ({ ReportPageLayout: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/components/reports/ReportChart", () => ({ ReportChart: () => null }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import SalesReportPage from "@/app/[locale]/(routes)/reports/sales/page";
import { getForecastByMonth, getPipelineValue } from "@/actions/reports/sales";
import { AuthenticationError } from "@/lib/authz/errors";
import { getReportScope } from "@/lib/authz/scopes/report-scope";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const NOW = new Date("2026-12-15T12:00:00Z");
const filters = { dateFrom: new Date("2026-11-01T00:00:00Z"), dateTo: NOW };
const deal = (budget: number, closeDate: string | null, probability: number | null, more: Row = {}) =>
  mockDeals.push({
    budget, currency: "EUR", status: "ACTIVE", deletedAt: null, approval_status: "NONE", assigned_to: "rep", createdBy: "boss",
    created_on: new Date("2026-11-20T10:00:00Z"), close_date: closeDate && new Date(closeDate),
    assigned_sales_stage: { probability }, ...more,
  });
const forecast = (scope = getReportScope({ id: "boss", role: "manager" })) => getForecastByMonth(filters, "EUR", scope, NOW);
const row = (name: string, deals: number, budget: number, weighted: number | null, notWeighted = 0) =>
  ({ name, deals, budget, weighted, notWeighted });

beforeEach(() => {
  mockDeals.length = 0;
  mockQueries.length = 0;
  mockRole = "manager";
  mockLocale = "en";
});

function seed() {
  // Prague is UTC+1 in winter: 23:59 on 14 December (yesterday) and midnight of 15 December (today).
  deal(10000, "2026-12-14T22:59:00Z", 25, { approval_status: "PENDING" });
  deal(4000, "2026-12-14T23:00:00Z", 50);
  // 23:59 on 31 December and midnight of 1 January; the second is 20,000 USD, so 10,000 EUR.
  deal(1000, "2026-12-31T22:59:00Z", 10);
  deal(20000, "2026-12-31T23:00:00Z", 30, { currency: "USD", approval_status: "REJECTED" });
  // A stage without a probability, and no stage at all.
  deal(5000, "2027-03-10T12:00:00Z", null);
  deal(2000, "2027-03-11T12:00:00Z", null, { assigned_sales_stage: null });
  // UTC+2 in summer: 23:59 on 30 June and midnight of 1 July. A probability of 0 is known: weighted 0.
  deal(600, "2027-06-30T21:59:00Z", 100);
  deal(800, "2027-06-30T22:00:00Z", 0);
  // No date; the pounds have no exchange rate and count as 1,000.
  deal(3000, null, 75);
  deal(1000, null, 50, { currency: "GBP" });
}

const expected = [
  row("overdue", 1, 10000, 2500),
  row("2026-12", 2, 5000, 2100), // 4,000 × 50% + 1,000 × 10%
  row("2027-01", 1, 10000, 3000),
  row("2027-03", 2, 7000, null, 7000),
  row("2027-06", 1, 600, 600),
  row("2027-07", 1, 800, 0),
  row("noCloseDate", 2, 4000, 2750), // 3,000 × 75% + 1,000 × 50%
  row("total", 10, 37400, 10950, 7000),
];

it("puts every open deal in the month it is expected to close in, or in the overdue or undated row", async () => {
  seed();
  expect(await forecast()).toEqual(expected);
});

it("adds up to the pipeline value of the same page", async () => {
  seed();
  // Converted deal by deal, 0.01 USD is 0.005 EUR, rounded to 0.01 each: 0.03 in all, not 0.02.
  for (let i = 0; i < 3; i++) deal(0.01, "2027-01-20T12:00:00Z", 10, { currency: "USD" });
  const rows = await forecast();
  const total = rows.pop()!;
  expect(total.budget).toBe(37400.03);
  expect(await getPipelineValue(filters, "EUR")).toBe(total.budget);
  expect(rows.reduce((sum, r) => sum + r.budget, 0)).toBeCloseTo(total.budget, 2);
  expect(rows.reduce((sum, r) => sum + r.deals, 0)).toBe(total.deals);
});

it("leaves out won, lost and deleted deals and those created outside the period", async () => {
  deal(100, "2027-01-20T12:00:00Z", 50);
  deal(1, "2027-01-20T12:00:00Z", 50, { status: "CLOSED" });
  deal(2, "2027-01-20T12:00:00Z", 50, { status: "INACTIVE" });
  deal(4, "2027-01-20T12:00:00Z", 50, { deletedAt: NOW });
  deal(8, "2027-01-20T12:00:00Z", 50, { created_on: new Date("2026-10-31T10:00:00Z") });
  expect(await forecast()).toEqual([row("2027-01", 1, 100, 50), row("total", 1, 100, 50)]);
});

it("keeps a deal without a probability apart from the others of its month", async () => {
  deal(1000, "2027-01-20T12:00:00Z", 40);
  deal(500, "2027-01-21T12:00:00Z", null);
  expect(await forecast()).toEqual([row("2027-01", 2, 1500, 400, 500), row("total", 2, 1500, 400, 500)]);
});

it("has no rows without open deals", async () => {
  expect(await forecast()).toEqual([]);
});

describe("who sees what", () => {
  beforeEach(() => {
    deal(100, "2027-01-20T12:00:00Z", 50);
    deal(200, "2027-01-20T12:00:00Z", 50, { assigned_to: "colleague", createdBy: "rep" });
    deal(400, "2027-01-20T12:00:00Z", 50, { assigned_to: "colleague" });
  });
  const totalShown = async () => (await pageRows()).at(-1);

  it("shows a user the deals assigned to them or created by them", async () => {
    mockRole = "user";
    expect(await totalShown()).toEqual(["Total", "2", "€300", "€150"]);
  });

  it("shows a manager all deals", async () => {
    expect(await totalShown()).toEqual(["Total", "3", "€700", "€350"]);
  });

  it("refuses a partner before reading any deal", async () => {
    mockRole = "partner";
    await expect(page()).rejects.toThrow(AuthenticationError);
    expect(mockQueries).toEqual([]);
  });
});

const page = async () => {
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
  try {
    const content = await SalesReportPage({ searchParams: Promise.resolve({ from: "2026-11-01", to: "2026-12-15" }) });
    const messages = jest.requireActual(`@/locales/${mockLocale}.json`);
    return renderToStaticMarkup(
      <NextIntlClientProvider locale={mockLocale} messages={messages} timeZone="Europe/Prague">{content}</NextIntlClientProvider>,
    );
  } finally {
    jest.useRealTimers();
  }
};
const pageRows = async () =>
  Array.from((await page()).matchAll(/<tr[^>]*>(.*?)<\/tr>/g), ([, tr]) =>
    Array.from(tr.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g), ([, cell]) => cell),
  );

describe("on the page", () => {
  it("shows the rows, with a dash where no probability is known", async () => {
    seed();
    expect(await pageRows()).toEqual([
      ["Expected close", "Opportunities", "Budget", "Weighted", "Not weighted"],
      ["Overdue", "1", "€10,000", "€2,500", "€0"],
      ["Dec 2026", "2", "€5,000", "€2,100", "€0"],
      ["Jan 2027", "1", "€10,000", "€3,000", "€0"],
      ["Mar 2027", "2", "€7,000", "–", "€7,000"],
      ["Jun 2027", "1", "€600", "€600", "€0"],
      ["Jul 2027", "1", "€800", "€0", "€0"],
      ["No close date", "2", "€4,000", "€2,750", "€0"],
      ["Total", "10", "€37,400", "€10,950", "€7,000"],
    ]);
  });

  it("explains and shows the unweighted column only when it is needed", async () => {
    deal(100, "2027-01-20T12:00:00Z", 50);
    expect(await page()).not.toContain("Not weighted");
    deal(100, "2027-01-20T12:00:00Z", null);
    expect(await page()).toContain("Not weighted is the budget of");
  });

  it("says so when there is nothing to forecast", async () => {
    expect(await page()).toContain("No data for this period");
  });

  it("names the rows in the user's language", async () => {
    deal(100, "2026-12-01T12:00:00Z", 50);
    deal(100, null, 50);
    mockLocale = "de";
    expect((await pageRows()).map((r) => r[0])).toEqual(["Erwarteter Abschluss", "Überfällig", "Ohne Abschlussdatum", "Gesamt"]);
  });
});
