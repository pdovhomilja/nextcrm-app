"use client";

import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

import { statuses } from "../table-data/data";
import { Lead } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import moment from "moment";
import type { useTranslations } from "next-intl";

type ConfigItem = { id: string; name: string };

type Translate = ReturnType<typeof useTranslations>;

export const createColumns = (
  t: Translate,
  leadSources: ConfigItem[],
  leadStatuses: ConfigItem[],
  leadTypes: ConfigItem[],
): ColumnDef<Lead>[] => [
  {
    accessorKey: "createdAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.expectedClose")} />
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
    accessorKey: "assigned_to_user",
    meta: { title: t("DataTable.columns.assignedTo") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),

    cell: ({ row }) => (
      <div className="w-[150px]">
        {
          //@ts-ignore
          //TODO: fix this
          row.getValue("assigned_to_user")?.name ?? t("DataTable.unassigned")
        }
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
        {
          //@ts-ignore
          //TODO: fix this
          row.getValue("company") ?? t("DataTable.unassigned")
        }
      </div>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    accessorKey: "firstName",
    meta: { title: t("DataTable.columns.personName") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.personName")} />
    ),

    cell: ({ row }) => (
      <Link href={`/crm/leads/${row.original.id}`} data-testid="lead-row-name">
        <div>
          {[row.original.firstName, row.original.lastName].filter(Boolean).join(" ")}
        </div>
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
    accessorKey: "phone",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.phone")} />
    ),

    cell: ({ row }) => <div className="w-[150px]">{row.getValue("phone")}</div>,
    enableSorting: false,
    enableHiding: false,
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
          <span>{t(`CrmPage.leads.status.${status.value}`)}</span>
        </div>
      );
    },
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id));
    },
  },
  {
    id: "actions",
    cell: ({ row }) => (
      <DataTableRowActions
        row={row}
        leadSources={leadSources}
        leadStatuses={leadStatuses}
        leadTypes={leadTypes}
      />
    ),
  },
];
