"use client";

import { ColumnDef } from "@tanstack/react-table";

import { Checkbox } from "@/components/ui/checkbox";
import { Target } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<Target>[] => [
  {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected()}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label={t("DataTable.selectAll")}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label={t("DataTable.selectRow")}
        onClick={(e) => e.stopPropagation()}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "created_on",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.dateCreated")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px]">
        {formatInAppTimeZone(row.getValue("created_on") as Date | null, "YY-MM-DD")}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "first_name",
    meta: { title: t("DataTable.columns.firstName") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.firstName")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("first_name")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "last_name",
    meta: { title: t("DataTable.columns.lastName") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.lastName")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("last_name")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "email",
    meta: { title: t("DataTable.columns.email") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.email")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("email")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "mobile_phone",
    meta: { title: t("DataTable.columns.mobile") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.mobile")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("mobile_phone")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "company",
    meta: { title: t("DataTable.columns.company") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.company")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("company")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "position",
    meta: { title: t("DataTable.columns.position") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.position")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("position")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "status",
    meta: { title: t("DataTable.columns.status") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.status")} />
    ),
    cell: ({ row }) => (
      <div className="">{row.original.status ? t("DataTable.active") : t("DataTable.inactive")}</div>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
