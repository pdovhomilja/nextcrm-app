// A lead's status is a row of crm_Lead_Statuses (lead_status_id), named by the admin in CRM settings.
jest.mock("@/app/[locale]/(routes)/crm/leads/table-components/data-table-row-actions", () => ({ DataTableRowActions: () => null }));
let filter: { column: Column<Lead>; options: { label: string; value: string }[] };
jest.mock("@/app/[locale]/(routes)/crm/leads/table-components/data-table-faceted-filter", () => ({
  DataTableFacetedFilter: (props: typeof filter) => { filter = props; return null; },
}));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import type { Column } from "@tanstack/react-table";
import en from "@/locales/en.json";
import { LeadDataTable } from "@/app/[locale]/(routes)/crm/leads/table-components/data-table";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

type Lead = { id: string; lastName: string };
const statuses = [{ id: "s1", name: "Contacted" }, { id: "s2", name: "Waiting for tender" }, { id: "s3", name: "Lost" }];
const lead = (id: string, lead_status_id: string | null) => ({ id, lastName: id, createdAt: new Date("2026-03-05T12:00:00Z"), updatedAt: null, lead_status_id });
const leads = [lead("L1", "s1"), lead("L2", "s2"), lead("L3", "s2"), lead("L4", null)];

const render = () => renderToStaticMarkup(
  <NextIntlClientProvider locale="en" timeZone="UTC" messages={en as never}>
    <LeadDataTable columns={[]} data={leads} leadStatuses={statuses} />
  </NextIntlClientProvider>,
);
const filterBy = (label: string) => {
  const value = [filter.options.find((o) => o.label === label)!.value];
  return filter.column.getFacetedRowModel().rows
    .filter((row) => filter.column.columnDef.filterFn instanceof Function && filter.column.columnDef.filterFn(row, "status", value, () => {}))
    .map((row) => row.original.id);
};

describe("leads list", () => {
  it("offers the configured statuses and finds the leads that have them", () => {
    render();
    expect(filter.options.map((o) => o.label)).toEqual(["Contacted", "Waiting for tender", "Lost"]);
    expect(filterBy("Waiting for tender")).toEqual(["L2", "L3"]);
    expect(filterBy("Contacted")).toEqual(["L1"]);
    expect(filterBy("Lost")).toEqual([]);
  });

  it("shows the status of each lead", () => {
    const cells = render().split("<tr").slice(2).map((tr) => statuses.filter((s) => tr.includes(s.name)).map((s) => s.name));
    expect(cells).toEqual([["Contacted"], ["Waiting for tender"], ["Waiting for tender"], []]);
  });

  it("titles the creation date as such", () => {
    const html = render();
    expect(html).toContain("26-03-05");
    expect(html).toContain("Date created");
    expect(html).not.toContain("Expected close");
  });
});
