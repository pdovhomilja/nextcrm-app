// Dates in the lists are rendered on the server and again in the browser; both must show them in the app's time zone.
// Catches a date in the process time zone only when that is not Europe/Prague: CI runs in UTC, run locally with TZ=UTC.
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/auth-client", () => ({}));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ColumnDef } from "@tanstack/react-table";
import { getColumns as accounts } from "@/app/[locale]/(routes)/crm/accounts/table-components/columns";
import { createColumns as contacts } from "@/app/[locale]/(routes)/crm/contacts/table-components/columns";
import { createColumns as leads } from "@/app/[locale]/(routes)/crm/leads/table-components/columns";
import { createColumns as opportunities } from "@/app/[locale]/(routes)/crm/opportunities/table-components/columns";
import { getColumns as contracts } from "@/app/[locale]/(routes)/crm/contracts/table-components/columns";
import { getColumns as accountTasks } from "@/app/[locale]/(routes)/crm/accounts/[accountId]/tasks-data-table/components/columns";
import { getColumns as targets } from "@/app/[locale]/(routes)/campaigns/targets/table-components/columns";
import { getColumns as targetLists } from "@/app/[locale]/(routes)/campaigns/target-lists/table-components/columns";
import { getColumns as documents } from "@/app/[locale]/(routes)/documents/components/columns";
import { getColumns as projects } from "@/app/[locale]/(routes)/projects/table-components/columns";
import { getColumns as projectTasks } from "@/app/[locale]/(routes)/projects/tasks/components/columns";
import { getColumns as users } from "@/app/[locale]/(routes)/admin/users/table-components/columns";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const t = ((key: string) => key) as never;
// 23:30 UTC on 16 December is 00:30 on 17 December in Prague
const at = new Date("2026-12-16T23:30:00Z");

const cell = (columns: ColumnDef<never>[], key: string) => {
  const column = columns.find((c) => (c as { accessorKey?: string }).accessorKey === key)!;
  const render = column.cell as (ctx: unknown) => React.ReactNode;
  return renderToStaticMarkup(<>{render({ row: { getValue: () => at, original: {} } })}</>);
};

describe("a date in a list", () => {
  it.each([
    ["accounts", () => cell(accounts(t) as never, "createdAt"), "26/12/17-00:30"],
    ["contacts", () => cell(contacts(t) as never, "created_on"), "26-12-17"],
    ["leads", () => cell(leads(t, [], [], []) as never, "createdAt"), "26-12-17"],
    ["leads, updated", () => cell(leads(t, [], [], []) as never, "updatedAt"), "26-12-17"],
    ["opportunities", () => cell(opportunities(t, { salesStages: [], types: [] } as never) as never, "close_date"), "26-12-17"],
    ["contracts", () => cell(contracts(t) as never, "createdAt"), "26-12-17"],
    ["contracts, updated", () => cell(contracts(t) as never, "updatedAt"), "26-12-17"],
    ["contracts, signed", () => cell(contracts(t) as never, "customerSignedDate"), "26-12-17"],
    ["tasks of an account", () => cell(accountTasks(t) as never, "dueDateAt"), "26-12-17"],
    ["targets", () => cell(targets(t) as never, "created_on"), "26-12-17"],
    ["target lists", () => cell(targetLists(t) as never, "created_on"), "26-12-17"],
    ["documents", () => cell(documents(t) as never, "createdAt"), "26-12-17"],
    ["projects", () => cell(projects(t) as never, "date_created"), "26-12-17"],
    ["project tasks", () => cell(projectTasks(t) as never, "dueDateAt"), "26-12-17"],
    ["users", () => cell(users(t, "en") as never, "created_on"), "2026/12/17-00:30"],
  ])("is shown in the app's time zone: %s", (_, render, expected) => {
    expect(render()).toContain(expected);
  });
});
