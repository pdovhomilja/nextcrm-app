"use client";

import { useState } from "react";
import { Cross2Icon } from "@radix-ui/react-icons";
import { Table } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTableViewOptions } from "./data-table-view-options";

import { documentSystemTypes, processingStatuses } from "../data/data";
import { DataTableFacetedFilter } from "./data-table-faceted-filter";
import { useTranslations } from "next-intl";

interface DataTableToolbarProps<TData> {
  table: Table<TData>;
}

export function DataTableToolbar<TData>({
  table,
}: DataTableToolbarProps<TData>) {
  const isFiltered = table.getState().columnFilters.length > 0;
  const t = useTranslations();
  const [searchMode, setSearchMode] = useState<"name" | "content">("name");

  return (
    <div className="flex items-center justify-between">
      <div className="flex flex-1 items-center space-x-2">
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border">
            <button
              className={`px-2 py-1 text-xs ${searchMode === "name" ? "bg-primary text-primary-foreground" : "text-muted-foreground"} rounded-s-md`}
              onClick={() => { setSearchMode("name"); table.setGlobalFilter(""); }}
            >
              {t("DataTable.columns.name")}
            </button>
            <button
              className={`px-2 py-1 text-xs ${searchMode === "content" ? "bg-primary text-primary-foreground" : "text-muted-foreground"} rounded-e-md`}
              onClick={() => { setSearchMode("content"); table.getColumn("document_name")?.setFilterValue(""); }}
            >
              {t("DocumentsPage.dataTable.searchContent")}
            </button>
          </div>

          {searchMode === "name" ? (
            <Input
              placeholder={t("DocumentsPage.dataTable.filterPlaceholder")}
              value={(table.getColumn("document_name")?.getFilterValue() as string) ?? ""}
              onChange={(event) =>
                table.getColumn("document_name")?.setFilterValue(event.target.value)
              }
              className="h-8 w-[150px] lg:w-[250px]"
            />
          ) : (
            <Input
              placeholder={t("DocumentsPage.dataTable.contentPlaceholder")}
              value={(table.getState().globalFilter as string) ?? ""}
              onChange={(event) => table.setGlobalFilter(event.target.value)}
              className="h-8 w-[150px] lg:w-[250px]"
            />
          )}
        </div>
        {table.getColumn("document_system_type") && (
          <DataTableFacetedFilter
            column={table.getColumn("document_system_type")}
            title={t("DataTable.columns.type")}
            options={documentSystemTypes.map((s) => ({
              ...s,
              label: t(`DocumentsPage.type.${s.value}`),
            }))}
          />
        )}
        {table.getColumn("processing_status") && (
          <DataTableFacetedFilter
            column={table.getColumn("processing_status")}
            title={t("DataTable.columns.status")}
            options={processingStatuses.map((s) => ({
              ...s,
              label: t(`DocumentsPage.status.${s.value}`),
            }))}
          />
        )}
        {isFiltered && (
          <Button
            variant="ghost"
            onClick={() => table.resetColumnFilters()}
            className="h-8 px-2 lg:px-3"
          >
            {t("DocumentsPage.dataTable.reset")}
            <Cross2Icon className="ms-2 h-4 w-4" />
          </Button>
        )}
      </div>
      <DataTableViewOptions table={table} />
    </div>
  );
}
