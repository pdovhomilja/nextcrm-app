"use client";

import { Cross2Icon } from "@radix-ui/react-icons";
import { Table } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTableViewOptions } from "./data-table-view-options";

import { priorities, statuses } from "../data/data";
import { DataTableFacetedFilter } from "./data-table-faceted-filter";
import { useTranslations } from "next-intl";

interface DataTableToolbarProps<TData> {
  table: Table<TData>;
}

export function DataTableToolbar<TData>({
  table,
}: DataTableToolbarProps<TData>) {
  const t = useTranslations();
  const isFiltered = table.getState().columnFilters.length > 0;

  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-1 items-center space-x-2">
        <Input
          placeholder={t("ProjectsPage.taskDocuments.filterPlaceholder")}
          value={
            (table.getColumn("document_name")?.getFilterValue() as string) ?? ""
          }
          onChange={(event) =>
            table.getColumn("document_name")?.setFilterValue(event.target.value)
          }
          className="h-8 w-[150px] lg:w-[350px]"
        />
        {table.getColumn("taskStatus") && (
          <DataTableFacetedFilter
            column={table.getColumn("taskStatus")}
            title={t("DataTable.columns.status")}
            options={statuses.map((s) => ({
              ...s,
              label: t(`ProjectsPage.tasks.status.${s.value}`),
            }))}
          />
        )}
        {table.getColumn("priority") && (
          <DataTableFacetedFilter
            column={table.getColumn("priority")}
            title={t("DataTable.columns.priority")}
            options={priorities.map((s) => ({
              ...s,
              label: t(`Common.${s.value}`),
            }))}
          />
        )}
        {isFiltered && (
          <Button
            variant="ghost"
            onClick={() => table.resetColumnFilters()}
            className="h-8 px-2 lg:px-3"
          >
            {t("DataTable.reset")}
            <Cross2Icon className="ms-2 h-4 w-4" />
          </Button>
        )}
      </div>
      <DataTableViewOptions table={table} />
    </div>
  );
}
