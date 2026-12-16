"use client";

import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

import { labels, priorities, statuses } from "../data/data";
import { Task } from "../data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<Task>[] => [
  /*   {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected()}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all"
        className="translate-y-[2px]"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Select row"
        className="translate-y-[2px]"
      />
    ),
    enableSorting: false,
    enableHiding: false,
  }, */
  {
    accessorKey: "dueDateAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.dueDate")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px]">
        {formatInAppTimeZone(row.getValue("dueDateAt") as Date | null, "YY-MM-DD")}
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "assigned_user",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),

    cell: ({ row }) => (
      <div className="w-[180px]">
        {
          //@ts-ignore
          //TODO: fix this
          row.getValue("assigned_user")?.name ?? t("DataTable.unassigned")
        }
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
    cell: ({ row }) => {
      const label = labels.find(
        (label) => label.value === row.original.content
      );

      return (
        <div className="flex space-x-2">
          {label && (
            <Badge variant="outline">
              {t(`ProjectsPage.tasks.label.${label.value}`)}
            </Badge>
          )}
          <span className="max-w-[500px] truncate font-medium">
            {row.getValue("title")}
          </span>
        </div>
      );
    },
  },
  {
    accessorKey: "taskStatus",
    meta: { title: t("DataTable.columns.status") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.status")} />
    ),
    cell: ({ row }) => {
      const status = statuses.find(
        (status) => status.value === row.getValue("taskStatus")
      );

      if (!status) {
        return null;
      }

      return (
        <div className="flex min-w-[100px] items-center">
          {status.icon && (
            <status.icon className="me-2 h-4 w-4 text-muted-foreground" />
          )}
          <span>{t(`ProjectsPage.tasks.status.${status.value}`)}</span>
        </div>
      );
    },
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id));
    },
  },
  {
    accessorKey: "priority",
    meta: { title: t("DataTable.columns.priority") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.priority")} />
    ),
    cell: ({ row }) => {
      const priority = priorities.find(
        (priority) => priority.value === row.getValue("priority")
      );

      if (!priority) {
        return null;
      }

      return (
        <div className="flex items-center">
          {priority.icon && (
            <priority.icon className="me-2 h-4 w-4 text-muted-foreground" />
          )}
          <span>{t(`Common.${priority.value}`)}</span>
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
