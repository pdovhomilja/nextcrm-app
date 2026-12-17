"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { DocumentRow } from "../data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { ProcessingStatusBadge } from "./processing-status-badge";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { useTranslations } from "next-intl";

const MIME_LABELS: Record<string, { name: string; className: string }> = {
  "application/pdf": { name: "PDF", className: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200" },
  "image/": { name: "IMG", className: "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200" },
  "application/vnd.openxmlformats": { name: "DOCX", className: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200" },
  "application/msword": { name: "DOC", className: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200" },
  "text/plain": { name: "TXT", className: "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200" },
};

function getMimeLabel(mimeType: string) {
  for (const [key, value] of Object.entries(MIME_LABELS)) {
    if (mimeType.startsWith(key)) return value;
  }
  return { name: null, className: "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200" };
}

const TYPE_COLORS: Record<string, string> = {
  RECEIPT: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200",
  CONTRACT: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
  OFFER: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200",
  OTHER: "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200",
};

type Translate = ReturnType<typeof useTranslations>;

export const getColumns = (t: Translate): ColumnDef<DocumentRow>[] => [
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
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "createdAt",
    meta: { title: t("DataTable.columns.date") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.date")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px] text-muted-foreground text-sm">
        {formatInAppTimeZone(row.getValue("createdAt") as Date | null, "YY-MM-DD")}
      </div>
    ),
    enableSorting: true,
  },
  {
    accessorKey: "document_name",
    meta: { title: t("DataTable.columns.document") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.document")} />
    ),
    cell: ({ row }) => {
      const mimeLabel = getMimeLabel(row.original.document_file_mimeType);
      const summary = row.original.summary;
      const isProcessing = row.original.processing_status === "PROCESSING" || row.original.processing_status === "PENDING";
      return (
        <div className="flex items-start gap-3">
          <Badge variant="outline" className={`text-xs shrink-0 ${mimeLabel.className}`}>
            {mimeLabel.name ?? t("DocumentsPage.dataTable.fileType")}
          </Badge>
          <div className="min-w-0">
            <span className="font-medium truncate block">
              {row.getValue("document_name")}
            </span>
            {isProcessing ? (
              <span className="text-xs text-muted-foreground italic">
                {t("DocumentsPage.dataTable.summaryPending")}
              </span>
            ) : summary ? (
              <span className="text-xs text-muted-foreground line-clamp-1">
                {summary}
              </span>
            ) : null}
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: "document_system_type",
    meta: { title: t("DataTable.columns.type") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.type")} />
    ),
    cell: ({ row }) => {
      const type = row.getValue("document_system_type") as string | null;
      if (!type) return <span className="text-muted-foreground">—</span>;
      return (
        <Badge variant="outline" className={`text-xs uppercase ${TYPE_COLORS[type] ?? ""}`}>
          {t(`DocumentsPage.type.${type}`)}
        </Badge>
      );
    },
    filterFn: (row, id, value) => value.includes(row.getValue(id)),
  },
  {
    id: "account",
    meta: { title: t("DataTable.columns.account") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.account")} />
    ),
    cell: ({ row }) => {
      const accounts = row.original.accounts;
      const accountName = accounts?.[0]?.account?.name;
      return accountName ? (
        <span className="text-sm text-primary">{accountName}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      );
    },
  },
  {
    accessorKey: "processing_status",
    meta: { title: t("DataTable.columns.status") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.status")} />
    ),
    cell: ({ row }) => (
      <ProcessingStatusBadge status={row.getValue("processing_status")} />
    ),
    filterFn: (row, id, value) => value.includes(row.getValue(id)),
  },
  {
    accessorKey: "assigned_to_user",
    meta: { title: t("DataTable.columns.assignedTo") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedTo")} />
    ),
    cell: ({ row }) => (
      <div className="w-[120px] text-sm">
        {(row.getValue("assigned_to_user") as { name: string | null } | null)?.name ?? t("DataTable.unassigned")}
      </div>
    ),
    enableSorting: false,
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
