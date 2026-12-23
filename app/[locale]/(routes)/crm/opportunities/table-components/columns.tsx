"use client";

import { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

import { statuses } from "../table-data/data";
import { Opportunity } from "../table-data/schema";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DataTableRowActions } from "./data-table-row-actions";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { daysInStage } from "@/lib/crm/days-in-stage";
import Link from "next/link";
import { formatCurrency, convertAmount, type Rate } from "@/lib/currency-format";
import { Decimal } from "@prisma/client/runtime/client";
import type { useTranslations } from "next-intl";

type ConfigItem = { id: string; name: string };

export type OpportunityConfig = {
  saleTypes: ConfigItem[];
  saleStages: ConfigItem[];
  campaigns: ConfigItem[];
  currencies: { code: string; name: string; symbol: string }[];
  displayCurrency?: string;
  exchangeRates?: Rate[];
};

type Translate = ReturnType<typeof useTranslations>;

export const createColumns = (t: Translate, config: OpportunityConfig): ColumnDef<Opportunity>[] => [
  /* {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected()}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label={t("DataTable.selectAll")}
        className="translate-y-[2px]"
      />
    ), 
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label={t("DataTable.selectRow")}
        className="translate-y-[2px]"
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  */
  {
    accessorKey: "close_date",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.expectedClose")} />
    ),
    cell: ({ row }) => (
      <div className="w-[80px]">
        {row.getValue("close_date")
          ? formatInAppTimeZone(row.getValue("close_date") as Date | null, "YY-MM-DD")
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
    accessorKey: "assigned_account",
    meta: { title: t("DataTable.columns.assignedAccount") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.assignedAccount")} />
    ),

    cell: ({ row }) => (
      <div className="w-[250px]">
        {
          //@ts-ignore
          //TODO: fix this
          row.getValue("assigned_account")?.name ?? t("DataTable.unassigned")
        }
      </div>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    accessorKey: "name",
    meta: { title: t("DataTable.columns.name") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.name")} />
    ),

    cell: ({ row }) => (
      <Link href={`/crm/opportunities/${row.original.id}`} data-testid="opportunity-row-name">
        <div className="w-[250px] overflow-hidden">{row.getValue("name")}</div>
      </Link>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "budget",
    meta: { title: t("DataTable.columns.budget") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.budget")} />
    ),

    cell: ({ row }) => {
      const budget = row.original.budget;
      const fromCurrency = row.original.currency || "EUR";
      if (!budget) return <div>—</div>;
      const amount = new Decimal(budget.toString());
      const targetCurrency = config.displayCurrency || fromCurrency;
      if (targetCurrency !== fromCurrency && config.exchangeRates?.length) {
        const converted = convertAmount(amount, fromCurrency, targetCurrency, config.exchangeRates);
        if (converted) return <div>{formatCurrency(converted, targetCurrency)}</div>;
      }
      return <div>{formatCurrency(amount, fromCurrency)}</div>;
    },
    enableSorting: true,
    enableHiding: true,
  },
  {
    id: "days_in_stage",
    // Only a number is sorted. Unknown is not 0 days, so it goes last in both directions, like the deals that are not open.
    accessorFn: (deal) => {
      const days = daysInStage(deal);
      return typeof days === "number" ? days : undefined;
    },
    sortUndefined: "last",
    sortingFn: "basic",
    meta: { title: t("DataTable.columns.daysInStage") },
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.daysInStage")} />
    ),
    cell: ({ row }) => {
      const days = daysInStage(row.original);
      if (days === null) return <div>—</div>;
      return (
        <div className="w-[120px]">
          <div>{days === "unknown" ? t("DataTable.unknown") : days}</div>
          <div className="text-xs text-muted-foreground">{row.original.assigned_sales_stage?.name}</div>
        </div>
      );
    },
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "next_step",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t("DataTable.columns.nextStep")} />
    ),

    cell: ({ row }) => (
      <div className="w-[150px]">{row.getValue("next_step")}</div>
    ),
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
          <span>{t(`CrmPage.opportunities.status.${status.value}`)}</span>
        </div>
      );
    },
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id));
    },
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} config={config} />,
  },
];
