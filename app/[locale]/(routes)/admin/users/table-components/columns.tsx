"use client";

import { formatInAppTimeZone } from "@/i18n/time-zone";

import { ColumnDef } from "@tanstack/react-table";

import { statuses } from "../table-data/data";
import { AdminUser } from "../table-data/schema";
import { DataTableRowActions } from "./data-table-row-actions";
import { DataTableColumnHeader } from "./data-table-column-header";
import { formatDistanceToNowStrict } from "date-fns";
import type { useTranslations } from "next-intl";
import { dateFnsLocale } from "@/i18n/date-fns-locale";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate, locale: string): ColumnDef<AdminUser>[] => [
  /*   {
    accessorKey: "id",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="id" />
    ),
    cell: ({ row }) => <div className="">{row.getValue("id")}</div>,
    enableSorting: false,
    enableHiding: false,
  }, */
  {
    accessorKey: "created_on",
    meta: { title: t("DataTable.columns.dateCreated") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.dateCreated")} />
    ),
    cell: ({ row }) => (
      <div className="w-[130px]">
        {formatInAppTimeZone(row.getValue("created_on") as Date | null, "YYYY/MM/DD-HH:mm")}
      </div>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "lastLoginAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.lastLogin")} />
    ),
    cell: ({ row }) => (
      <div className="min-w-[150px]">
        {/*   {moment(row.getValue("lastLoginAt")).format("YYYY/MM/DD-HH:mm")} */}
        {formatDistanceToNowStrict(
          new Date(row.original.lastLoginAt || new Date()),
          {
            addSuffix: true,
            locale: dateFnsLocale(locale),
          }
        )}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "name",
    meta: { title: t("DataTable.columns.personName") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.personName")} />
    ),

    cell: ({ row }) => <div className="">{row.getValue("name")}</div>,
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
    accessorKey: "role",
    meta: { title: t("DataTable.columns.role") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.role")} />
    ),

    cell: ({ row }) => (
      <div className="">{t(`AdminPage.users.roleValues.${row.original.role ?? "user"}`)}</div>
    ),
    enableSorting: true,
    enableHiding: true,
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id));
    },
  },

  {
    accessorKey: "userStatus",
    meta: { title: t("DataTable.columns.status") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.status")} />
    ),
    cell: ({ row }) => {
      const status = statuses.find(
        (status) => status.value === row.getValue("userStatus")
      );

      if (!status) {
        return null;
      }

      return (
        <div className="flex items-center">
          {status.icon && (
            <status.icon className="me-2 h-4 w-4 text-muted-foreground" />
          )}
          <span>{t(`AdminPage.users.status.${status.value}`)}</span>
        </div>
      );
    },
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id));
    },
  },
  {
    accessorKey: "userLanguage",
    meta: { title: t("DataTable.columns.language") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.language")} />
    ),

    cell: ({ row }) => <div className="">{row.getValue("userLanguage")}</div>,
    enableSorting: true,
    enableHiding: true,
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
