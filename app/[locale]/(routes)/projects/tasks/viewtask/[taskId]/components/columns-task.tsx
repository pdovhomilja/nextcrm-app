"use client";

import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

import { labels, priorities, statuses } from "../data/data";
import { Task } from "../data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import moment from "moment";
import { DataTableRowActionsTasks } from "./data-table-row-actions-tasks";
import type { useTranslations } from "next-intl";

type Translate = ReturnType<typeof useTranslations>;

export const getColumnsTask = (t: Translate): ColumnDef<Task>[] => [
  {
    accessorKey: "assigned_to_user",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),

    cell: ({ row }) => (
      <div className="w-[150px]">
        {
          //@ts-ignore
          //TODO: fix this - must change schema but problem is if value is null now. You must change db
          row.original.assigned_to_user.name ?? t("DataTable.unassigned")
        }
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "document_name",
    meta: { title: t("DataTable.columns.documentName") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.documentName")} />
    ),
    cell: ({ row }) => {
      const label = labels.find(
        (label) => label.value === row.original.document_name
      );

      return (
        <div className="flex space-x-2">
          {label && (
            <Badge variant="outline">
              {t(`ProjectsPage.tasks.label.${label.value}`)}
            </Badge>
          )}
          <span className="max-w-[500px] truncate font-medium">
            {row.original.document_name}
          </span>
        </div>
      );
    },
  },

  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActionsTasks row={row} />,
  },
];
