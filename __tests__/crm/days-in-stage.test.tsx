/**
 * How long an open deal has been in its current sales stage, on the pipeline board and in the opportunities list. The
 * board, the columns and the table library are the real ones; the days are counted by hand on a calendar.
 */
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }) }));
const mockRefresh = jest.fn();
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/actions/crm/opportunities/mark-opportunity-won", () => ({ markOpportunityWon: jest.fn() }));
jest.mock("@/actions/crm/opportunities/update-opportunity", () => ({ updateOpportunity: jest.fn() }));
jest.mock("@/actions/crm/opportunity/dashboard/set-inactive", () => ({ setInactiveOpportunity: jest.fn() }));
jest.mock("@/actions/crm/opportunities/delete-opportunity", () => ({ deleteOpportunity: jest.fn() }));
jest.mock("@/app/[locale]/(routes)/crm/opportunities/components/NewOpportunityForm", () => ({ NewOpportunityForm: () => null }));
jest.mock("@/app/[locale]/(routes)/crm/opportunities/components/UpdateOpportunityForm", () => ({ UpdateOpportunityForm: () => null }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { createTable, getCoreRowModel, getSortedRowModel } from "@tanstack/react-table";
import en from "@/locales/en.json";
import ar from "@/locales/ar.json";
import CRMKanban from "@/app/[locale]/(routes)/crm/dashboard/_components/CRMKanban";
import { createColumns } from "@/app/[locale]/(routes)/crm/opportunities/table-components/columns";
import type { Opportunity } from "@/app/[locale]/(routes)/crm/opportunities/table-data/schema";
import { daysInStage } from "@/lib/crm/days-in-stage";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

// 23 December 2026, 09:00 in Prague
const NOW = new Date("2026-12-23T08:00:00Z");
beforeAll(() => { jest.useFakeTimers({ now: NOW }); });
afterAll(() => { jest.useRealTimers(); });

const deal = (name: string, entered: string | null | undefined, more: object = {}) => ({
  id: name, name, status: "ACTIVE", sales_stage: "s1", assigned_sales_stage: { name: "New" }, budget: 1000, currency: "EUR",
  description: null, next_step: null, close_date: null, expected_revenue: 0,
  stage_entered_at: entered ? new Date(entered) : entered, ...more,
});

describe("the days are calendar days in the app's time zone", () => {
  const open = (at: Date | string | null | undefined) => ({ status: "ACTIVE", sales_stage: "s1", stage_entered_at: at });

  it.each([
    ["entered an hour ago", "2026-12-23T07:00:00Z", "2026-12-23T08:00:00Z", 0],
    ["entered on 1 December", "2026-12-01T15:00:00Z", "2026-12-23T08:00:00Z", 22],
    // 22:59 UTC is 23:59 in Prague, 23:00 UTC is midnight: one minute, one day.
    ["one minute before midnight in Prague", "2026-12-22T22:59:00Z", "2026-12-23T08:00:00Z", 1],
    ["at midnight in Prague", "2026-12-22T23:00:00Z", "2026-12-23T08:00:00Z", 0],
    ["seen one minute later, past midnight", "2026-12-22T22:59:00Z", "2026-12-22T23:00:00Z", 1],
    ["seen at 23:59 of the same day", "2026-12-21T23:00:00Z", "2026-12-22T22:59:00Z", 0],
    // Summer time starts on 29 March 2026 and ends on 25 October 2026, so these weeks have 167 and 169 hours.
    ["a week with a 23-hour day", "2026-03-25T23:00:00Z", "2026-04-01T22:00:00Z", 7],
    ["a week with a 25-hour day", "2026-10-21T22:00:00Z", "2026-10-28T23:00:00Z", 7],
    ["the last minute of a 25-hour day", "2026-10-24T22:00:00Z", "2026-10-25T22:59:00Z", 0],
    ["over a leap day", "2028-02-28T12:00:00Z", "2028-03-01T12:00:00Z", 2],
    ["the browser's clock is behind", "2026-12-24T08:00:00Z", "2026-12-23T08:00:00Z", 0],
  ])("%s", (_name, entered, now, days) => {
    expect(daysInStage(open(new Date(entered)), new Date(now))).toBe(days);
    expect(daysInStage(open(entered), new Date(now))).toBe(days);
  });

  it("does not turn a missing date into 0 days", () => {
    expect(daysInStage(open(null), NOW)).toBe("unknown");
    expect(daysInStage(open(undefined), NOW)).toBe("unknown");
  });

  it.each([
    ["won", { status: "CLOSED" }], ["lost", { status: "INACTIVE" }], ["pending", { status: "PENDING" }],
    // Creating a deal records the date even when no stage is chosen.
    ["without a stage", { sales_stage: null }],
  ])("counts nothing for a deal that is %s", (_name, more) => {
    expect(daysInStage({ ...open(new Date("2026-12-01T15:00:00Z")), ...more }, NOW)).toBeNull();
    expect(daysInStage({ ...open(null), ...more }, NOW)).toBeNull();
  });
});

describe("the pipeline board", () => {
  const stages = [{ id: "s1", name: "New", probability: 10 }, { id: "s2", name: "Offer", probability: 50 }];
  const text = (locale: string, messages: object, ...deals: object[]) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} timeZone="Europe/Prague" messages={messages as never}>
        <CRMKanban salesStages={stages as never} opportunities={deals as never} crmData={{}} />
      </NextIntlClientProvider>,
    ).replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");

  it("shows the days on every open deal, and unknown without a date", () => {
    const html = text("en", en, deal("old", "2026-12-01T15:00:00Z"), deal("today", "2026-12-22T23:00:00Z", { sales_stage: "s2" }), deal("undated", null));
    const card = (name: string) => html.split(`|${name}|`)[1].split("Days in stage:|")[1].split("|")[0];
    expect([card("old"), card("today"), card("undated")]).toEqual(["22", "0", "Unknown"]);
  });

  it("shows no days on won and lost deals", () => {
    const html = text("en", en, deal("w", "2026-12-01T15:00:00Z", { status: "CLOSED" }), deal("l", "2026-12-01T15:00:00Z", { status: "INACTIVE" }));
    expect(html).toContain("|w|");
    expect(html).toContain("|l|");
    expect(html).not.toContain("Days in stage");
  });

  it("is translated", () => {
    const html = text("ar", ar, deal("old", "2026-12-01T15:00:00Z"), deal("undated", null));
    expect(html).toContain("الأيام في المرحلة:|22|");
    expect(html).toContain("الأيام في المرحلة:|غير معروف|");
  });
});

describe("the opportunities list", () => {
  const t = createTranslator({ locale: "en", messages: en }) as never;
  const columns = createColumns(t, { saleTypes: [], saleStages: [], campaigns: [], currencies: [] });
  const rows = [
    deal("undated", null),
    deal("9 days", "2026-12-14T10:00:00Z"),
    deal("won", "2026-01-01T10:00:00Z", { status: "CLOSED" }),
    deal("today", "2026-12-23T07:00:00Z"),
    deal("100 days", "2026-09-14T10:00:00Z", { assigned_sales_stage: { name: "Offer" } }),
    deal("no stage", "2026-01-01T10:00:00Z", { sales_stage: null, assigned_sales_stage: null }),
  ] as unknown as Opportunity[];
  const table = (desc: boolean) =>
    createTable<Opportunity>({
      data: rows, columns, state: { sorting: [{ id: "days_in_stage", desc }], columnPinning: {} } as never, onStateChange: () => {},
      renderFallbackValue: null, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
    });

  it("shows the days with the stage", () => {
    const cells = table(true).getCoreRowModel().rows.map((row) => {
      const cell = row.getAllCells().find((c) => c.column.id === "days_in_stage")!;
      const render = cell.column.columnDef.cell as (ctx: unknown) => React.ReactNode;
      return renderToStaticMarkup(<>{render(cell.getContext())}</>).replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
    });
    expect(cells).toEqual(["|Unknown|New|", "|9|New|", "|—|", "|0|New|", "|100|Offer|", "|—|"]);
  });

  it.each([
    ["longest first", true, ["100 days", "9 days", "today"]],
    ["shortest first", false, ["today", "9 days", "100 days"]],
  ])("sorts by days, with everything that has no number last: %s", (_name, desc, first) => {
    const names = table(desc).getSortedRowModel().rows.map((row) => row.original.name);
    expect(names.slice(0, 3)).toEqual(first);
    expect(names.slice(3).sort()).toEqual(["no stage", "undated", "won"]);
  });

  it("can be sorted and hidden under its translated name", () => {
    const column = table(true).getColumn("days_in_stage")!;
    expect([column.getCanSort(), column.getCanHide(), column.columnDef.meta?.title]).toEqual([true, true, "Days in stage"]);
  });
});
