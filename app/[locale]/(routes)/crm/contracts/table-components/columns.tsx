"use client";

import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

import { statuses } from "../table-data/data";
import { Lead } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import moment from "moment";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<Lead>[] => [
  {
    accessorKey: "createdAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.created")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px]">
        {row.getValue("createdAt")
          ? moment(row.getValue("createdAt")).format("YY-MM-DD")
          : "—"}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "updatedAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.lastUpdate")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px]">
        {row.getValue("updatedAt")
          ? moment(row.getValue("updatedAt")).format("YY-MM-DD")
          : "—"}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "customerSignedDate",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.customerSigned")} />
    ),
    cell: ({ row }) => (
      <div className="w-[150px]">
        {row.getValue("customerSignedDate")
          ? moment(row.getValue("customerSignedDate")).format("YY-MM-DD")
          : t("CrmPage.contracts.notSigned")}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "title",
    meta: { title: t("DataTable.columns.title") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.title")} />
    ),

    cell: ({ row }) => <div className="w-[150px]">{row.getValue("title")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "assigned_to_user",
    meta: { title: t("DataTable.columns.assignedTo") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),

    cell: ({ row }) => (
      <div className="w-[150px]">
        {row.original.assigned_to_user
          ? row.original.assigned_to_user.name
          : t("DataTable.unassigned")}
      </div>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "company",
    meta: { title: t("DataTable.columns.company") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.company")} />
    ),

    cell: ({ row }) => (
      <div className="">
        {row.original.assigned_account
          ? row.original.assigned_account.name
          : t("DataTable.unassigned")}
      </div>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    accessorKey: "status",
    meta: { title: t("DataTable.columns.status") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.status")} />
    ),
    cell: ({ row }) => {
      const status = statuses.find(
        (status) => status.value === row.getValue("status")
      );
      if (!status) {
        return null;
      }
      return (
        <div className="flex w-[100px] items-center">
          {status.icon && (
            <status.icon className="me-2 h-4 w-4 text-muted-foreground" />
          )}
          <span>{t(`CrmPage.contracts.status.${status.value}`)}</span>
        </div>
      );
    },
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id));
    },
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
