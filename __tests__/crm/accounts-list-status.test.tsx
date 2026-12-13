import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import cz from "@/locales/cz.json";
import { getColumns } from "@/app/[locale]/(routes)/crm/accounts/table-components/columns";

jest.mock("@/app/[locale]/(routes)/crm/accounts/table-components/data-table-row-actions", () => ({ DataTableRowActions: () => null }));
(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const t = createTranslator({ locale: "cs", messages: cz as never }) as unknown as Parameters<typeof getColumns>[0];
const statusCell = (stored: string | null) => {
  const column = getColumns(t).find((c) => "accessorKey" in c && c.accessorKey === "status")!;
  const html = renderToStaticMarkup((column.cell as (ctx: object) => React.ReactElement)({ row: { getValue: () => stored } }));
  return html.match(/[^<>]+(?=<\/)/)?.[0] ?? "";
};

// "Active" is written by the app, MCP, conversion and the ERP connectors; "Inactive" is the database default and
// the MongoDB migration's; the update action and plugins can store any text.
it.each([
  ["Active", "Aktivní"],
  ["Inactive", "Neaktivní"],
  ["IN_PROGRESS", "Probíhá"],
  ["Na prodej", "Na prodej"],
  [null, ""],
])("shows the stored account status %s as %s", (stored, shown) => {
  expect(statusCell(stored)).toBe(shown);
});
