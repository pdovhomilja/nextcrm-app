"use client";

import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

import { Opportunity } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { useTranslations } from "next-intl";

type ConfigItem = { id: string; name: string };

type Translate = ReturnType<typeof useTranslations>;

export const createColumns = (t: Translate, contactTypes: ConfigItem[] = []): ColumnDef<Opportunity>[] => [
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
    accessorKey: "assigned_to_user",
    meta: { title: t("DataTable.columns.assignedTo") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),
    cell: ({ row }) => (
      <div className="w-[150px]">
        {(row.getValue("assigned_to_user") as { name?: string } | null)?.name ??
          t("DataTable.unassigned")}
      </div>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "assigned_account",
    meta: { title: t("DataTable.columns.assignedAccount") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedAccount")} />
    ),
    cell: ({ row }) => (
      <div className="min-w-[150px]">
        {(row.original as any).assigned_accounts?.name ?? t("DataTable.unassigned")}
      </div>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    accessorKey: "first_name",
    meta: { title: t("DataTable.columns.personName") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.personName")} />
    ),
    cell: ({ row }) => <div className="">{row.getValue("first_name")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "last_name",
    meta: { title: t("DataTable.columns.surname") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.surname")} />
    ),
    cell: ({ row }) => (
      <Link href={`/crm/contacts/${row.original.id}`} data-testid="contact-row-name">
        <div className="">{row.getValue("last_name")}</div>
      </Link>
    ),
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
    cell: ({ row }) => (
      <DataTableRowActions row={row} contactTypes={contactTypes} />
    ),
  },
];
