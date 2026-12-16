"use client";

import { ColumnDef } from "@tanstack/react-table";

import { TargetList } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<TargetList>[] => [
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
    accessorKey: "name",
    meta: { title: t("DataTable.columns.name") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.name")} />
    ),
    cell: ({ row }) => <div className="font-medium">{row.getValue("name")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "description",
    meta: { title: t("DataTable.columns.description") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.description")} />
    ),
    cell: ({ row }) => (
      <div className="max-w-[300px] truncate">{row.getValue("description")}</div>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "_count",
    meta: { title: t("CampaignsPage.targets.title") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("CampaignsPage.targets.title")} />
    ),
    cell: ({ row }) => (
      <div className="">
        {(row.getValue("_count") as any)?.targets ?? 0}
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
