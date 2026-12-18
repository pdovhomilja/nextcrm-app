"use client";

import * as React from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import {
  ColumnDef,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Cross2Icon, DotsHorizontalIcon } from "@radix-ui/react-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DoubleArrowLeftIcon,
  DoubleArrowRightIcon,
} from "@radix-ui/react-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import AlertModal from "@/components/modals/alert-modal";
import { toast } from "sonner";
import { deleteCampaign } from "@/actions/campaigns/delete-campaign";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";

type Campaign = {
  id: string;
  name: string;
  status: string | null;
  scheduled_at: Date | null;
  sent_at: Date | null;
  created_on: Date | null;
  recipients: number;
  template?: { name: string } | null;
  created_by_user?: { name: string | null } | null;
};

export const STATUS_OPTIONS = ["All", "draft", "scheduled", "sending", "sent", "no_recipients", "paused"];

// A stored status that is not in the list has no translation and is shown as it is.
const statusLabel = (t: ReturnType<typeof useTranslations>, status: string) =>
  STATUS_OPTIONS.includes(status) ? t(`CampaignsPage.status.${status}`) : status;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const statusBadgeClass = (status: string | null): string => {
  switch (status) {
    case "draft":
      return "bg-gray-100 text-gray-800 hover:bg-gray-100";
    case "scheduled":
      return "bg-blue-100 text-blue-800 hover:bg-blue-100";
    case "sending":
      return "bg-amber-100 text-amber-800 hover:bg-amber-100";
    case "sent":
      return "bg-green-100 text-green-800 hover:bg-green-100";
    case "paused":
      return "bg-orange-100 text-orange-800 hover:bg-orange-100";
    default:
      return "bg-gray-100 text-gray-700 hover:bg-gray-100";
  }
};

function CampaignRowActions({ row }: { row: { original: Campaign } }) {
  const tTable = useTranslations("DataTable");
  const t = useTranslations();
  const router = useRouter();
  const campaign = row.original;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const onDelete = async () => {
    setLoading(true);
    const result = await deleteCampaign(campaign.id);
    setLoading(false);
    setOpen(false);
    if ("error" in result) {
      toast.error(listErrorText(tTable, result.error));
      return;
    }
    toast.success(t("CampaignsPage.deleted"));
    router.refresh();
  };

  return (
    <>
      <AlertModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={onDelete}
        loading={loading}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="flex h-8 w-8 p-0 data-[state=open]:bg-muted"
          >
            <DotsHorizontalIcon className="h-4 w-4" />
            <span className="sr-only">{t("DataTable.openMenu")}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[160px]">
          <DropdownMenuItem
            onClick={() => router.push(`/campaigns/${campaign.id}`)}
          >
            {t("DataTable.actions.view")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setOpen(true)}>
            {t("DataTable.actions.delete")}
            <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

const getColumns = (t: ReturnType<typeof useTranslations>): ColumnDef<Campaign>[] => [
  {
    accessorKey: "name",
    header: t("DataTable.columns.name"),
    cell: ({ row }) => (
      <Link
        href={`/campaigns/${row.original.id}`}
        className="font-medium hover:underline"
      >
        {row.getValue("name")}
      </Link>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "status",
    header: t("DataTable.columns.status"),
    cell: ({ row }) => {
      const status = row.getValue("status") as string | null;
      return status ? (
        <Badge className={statusBadgeClass(status)} variant="secondary">
          {statusLabel(t, status)}
        </Badge>
      ) : (
        <span className="text-muted-foreground">—</span>
      );
    },
    enableSorting: true,
    enableHiding: true,
  },
  {
    accessorKey: "scheduled_at",
    header: t("CampaignsPage.scheduledAt"),
    cell: ({ row }) => (
      <div className="w-[100px]">
        {row.getValue("scheduled_at")
          ? <bdi>{formatInAppTimeZone(row.getValue("scheduled_at"), "YYYY-MM-DD HH:mm")}</bdi>
          : "—"}
      </div>
    ),
    enableSorting: true,
    enableHiding: true,
  },
  {
    id: "recipients",
    header: t("CampaignsPage.recipients"),
    cell: ({ row }) => (
      <div className="text-end tabular-nums">
        {row.original.recipients}
      </div>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    id: "template_name",
    header: t("CampaignsPage.template"),
    cell: ({ row }) => (
      <div>{row.original.template?.name ?? "—"}</div>
    ),
    enableSorting: false,
    enableHiding: true,
  },
  {
    id: "actions",
    cell: ({ row }) => <CampaignRowActions row={row} />,
  },
];

const CampaignsView = ({ data }: { data: Campaign[] }) => {
  const t = useTranslations();
  const columns = React.useMemo(() => getColumns(t), [t]);
  const [rowSelection, setRowSelection] = React.useState({});
  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>({});
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    []
  );
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [selectedStatus, setSelectedStatus] = React.useState<string>("All");

  const filteredData = React.useMemo(() => {
    if (selectedStatus === "All") return data;
    return data.filter((c) => c.status === selectedStatus);
  }, [data, selectedStatus]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
    },
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  const isFiltered =
    table.getState().columnFilters.length > 0 || selectedStatus !== "All";

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex justify-between">
          <div>
            <CardTitle>{t("CampaignsPage.all")}</CardTitle>
            <CardDescription></CardDescription>
          </div>
        </div>
        <Separator />
      </CardHeader>

      <CardContent>
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="flex items-center justify-between">
            <div className="flex flex-1 items-center space-x-2">
              <Input
                placeholder={t("DataTable.filterByName")}
                value={
                  (table.getColumn("name")?.getFilterValue() as string) ?? ""
                }
                onChange={(event) =>
                  table.getColumn("name")?.setFilterValue(event.target.value)
                }
                className="h-8 w-[150px] lg:w-[250px]"
              />
              <Select
                value={selectedStatus}
                onValueChange={(value) => setSelectedStatus(value)}
              >
                <SelectTrigger className="h-8 w-[130px]">
                  <SelectValue placeholder={t("DataTable.columns.status")} />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s === "All" ? t("CampaignsPage.allStatuses") : capitalize(statusLabel(t, s))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isFiltered && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    table.resetColumnFilters();
                    setSelectedStatus("All");
                  }}
                  className="h-8 px-2 lg:px-3"
                >
                  {t("DataTable.reset")}
                  <Cross2Icon className="ms-2 h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Table */}
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows?.length ? (
                  table.getRowModel().rows.map((row) => (
                    <TableRow
                      key={row.id}
                      data-state={row.getIsSelected() && "selected"}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext()
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={columns.length}
                      className="h-24 text-center"
                    >
                      {t("CampaignsPage.empty")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between px-2">
            <div className="flex-1 text-sm text-muted-foreground">
              {t("DataTable.rowsSelected", {
                selected: table.getFilteredSelectedRowModel().rows.length,
                total: table.getFilteredRowModel().rows.length,
              })}
            </div>
            <div className="flex items-center space-x-6 lg:space-x-8">
              <div className="flex items-center space-x-2">
                <p className="text-sm font-medium">{t("DataTable.rowsPerPage")}</p>
                <Select
                  value={`${table.getState().pagination.pageSize}`}
                  onValueChange={(value) => {
                    table.setPageSize(Number(value));
                  }}
                >
                  <SelectTrigger className="h-8 w-[70px]">
                    <SelectValue
                      placeholder={table.getState().pagination.pageSize}
                    />
                  </SelectTrigger>
                  <SelectContent side="top">
                    {[10, 20, 30, 40, 50].map((pageSize) => (
                      <SelectItem key={pageSize} value={`${pageSize}`}>
                        {pageSize}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex w-[100px] items-center justify-center text-sm font-medium">
                {t("DataTable.page", {
                  page: table.getState().pagination.pageIndex + 1,
                  total: table.getPageCount(),
                })}
              </div>
              <div className="flex items-center space-x-2">
                <Button
                  variant="outline"
                  className="hidden h-8 w-8 p-0 lg:flex"
                  onClick={() => table.setPageIndex(0)}
                  disabled={!table.getCanPreviousPage()}
                >
                  <span className="sr-only">{t("DataTable.goToFirst")}</span>
                  <DoubleArrowLeftIcon className="h-4 w-4 rtl:rotate-180" />
                </Button>
                <Button
                  variant="outline"
                  className="h-8 w-8 p-0"
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                >
                  <span className="sr-only">{t("DataTable.goToPrev")}</span>
                  <ChevronLeftIcon className="h-4 w-4 rtl:rotate-180" />
                </Button>
                <Button
                  variant="outline"
                  className="h-8 w-8 p-0"
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                >
                  <span className="sr-only">{t("DataTable.goToNext")}</span>
                  <ChevronRightIcon className="h-4 w-4 rtl:rotate-180" />
                </Button>
                <Button
                  variant="outline"
                  className="hidden h-8 w-8 p-0 lg:flex"
                  onClick={() =>
                    table.setPageIndex(table.getPageCount() - 1)
                  }
                  disabled={!table.getCanNextPage()}
                >
                  <span className="sr-only">{t("DataTable.goToLast")}</span>
                  <DoubleArrowRightIcon className="h-4 w-4 rtl:rotate-180" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default CampaignsView;
