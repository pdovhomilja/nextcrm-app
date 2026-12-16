"use client";

import { ColumnDef } from "@tanstack/react-table";

import { statuses } from "../table-data/data";
import { Account } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import Link from "next/link";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<Account>[] => [
  {
    accessorKey: "createdAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.created")} />
    ),
    cell: ({ row }) => (
      <div className="">
        {formatInAppTimeZone(row.getValue("createdAt") as Date | null, "YY/MM/DD-HH:mm")}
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
    accessorKey: "name",
    meta: { title: t("DataTable.columns.name") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.name")} />
    ),

    cell: ({ row }) => (
      <Link href={`/crm/accounts/${row.original?.id}`} data-testid="account-row-name">
        <div className="w-[250px]">{row.original.name}</div>
      </Link>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    accessorKey: "email",
    meta: { title: t("DataTable.columns.email") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.email")} />
    ),

    cell: ({ row }) => <div className="w-[150px]">{row.getValue("email")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "contacts",
    meta: { title: t("DataTable.columns.accountContact") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.accountContact")} />
    ),

    cell: ({ row }) => (
      <div className="w-[150px]">
        {row.original.contacts?.map(
          (contact: any) => [contact.first_name, contact.last_name].filter(Boolean).join(" ")
        )}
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
        return <div className="w-[100px]">{row.getValue("status")}</div>;
      }

      return (
        <div className="flex w-[100px] items-center">
          {status.icon && (
            <status.icon className="me-2 h-4 w-4 text-muted-foreground" />
          )}
          <span>{t(`CrmPage.accounts.status.${status.value}`)}</span>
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
