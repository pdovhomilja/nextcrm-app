"use client";

import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";

import { visibility } from "../data/data";
import { Task } from "../data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import Link from "next/link";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<Task>[] => [
  {
    accessorKey: "date_created",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("ProjectsPage.dataTable.dateCreated")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px]">
        {formatInAppTimeZone(row.getValue("date_created") as Date | null, "YY-MM-DD")}
      </div>
    ),
    enableSorting: true,
    enableHiding: false,
  },
  {
    accessorKey: "assigned_user",
    meta: { title: t("DataTable.columns.assignedTo") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),

    cell: ({ row }) => (
      <div className="w-[150px]">
        {row.original.assigned_user.name ?? t("DataTable.unassigned")}
      </div>
    ),
    enableSorting: true,
    enableHiding: true,
  },

  {
    accessorKey: "title",
    meta: { title: t("DataTable.columns.name") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.name")} />
    ),
    cell: ({ row }) => (
      <Link href={`/projects/boards/${row.original.id}`}>
        <div className="w-[300px]">
          {row.getValue("title")}
          {row.original.isTemplate && (
            <Badge variant="secondary" className="ms-2">
              {t("ProjectsPage.newProject.templateLabel")}
            </Badge>
          )}
        </div>
      </Link>
    ),
  },
  {
    accessorKey: "description",
    meta: { title: t("DataTable.columns.description") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.description")} />
    ),
    cell: ({ row }) => (
      <div className="w-[300px]">{row.getValue("description")}</div>
    ),
  },
  {
    accessorKey: "visibility",
    meta: { title: t("ProjectsPage.dataTable.visibility") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("ProjectsPage.dataTable.visibility")} />
    ),
    cell: ({ row }) => {
      const status = visibility.find(
        (status) => status.value === row.getValue("visibility")
      );

      if (!status) {
        return null;
      }

      return (
        <div className="flex w-[100px] items-center">
          <Badge variant="outline">
            {t(`ProjectsPage.newProject.${status.value}`)}
          </Badge>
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
