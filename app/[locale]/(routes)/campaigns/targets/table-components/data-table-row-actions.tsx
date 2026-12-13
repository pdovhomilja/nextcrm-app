"use client";

import { DotsHorizontalIcon } from "@radix-ui/react-icons";
import { Row } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { targetSchema } from "../table-data/schema";
import { useRouter } from "next/navigation";
import AlertModal from "@/components/modals/alert-modal";
import { useState } from "react";
import { toast } from "sonner";
import { deleteTarget } from "@/actions/crm/targets/delete-target";
import RightViewModalNoTrigger from "@/components/modals/right-view-notrigger";
import { UpdateTargetForm } from "../components/UpdateTargetForm";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";

interface DataTableRowActionsProps<TData> {
  row: Row<TData>;
}

export function DataTableRowActions<TData>({
  row,
}: DataTableRowActionsProps<TData>) {
  const router = useRouter();
  const t = useTranslations("CampaignsPage.targets");
  const tTable = useTranslations("DataTable");
  const tCrm = useTranslations("CrmPage");
  const target = targetSchema.parse(row.original);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);


  const onDelete = async () => {
    setLoading(true);
    const result = await deleteTarget(target?.id);
    setLoading(false);
    setOpen(false);
    if (result.error) {
      toast.error(listErrorText(tTable, result.error));
      return;
    }
    toast.success(t("deleted"));
    router.refresh();
  };

  return (
    <>
      <AlertModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={onDelete}
        loading={loading}
        description={tCrm("softDeleteDescription")}
      />
      <RightViewModalNoTrigger
        title={t("updateTitle", {
          name: [target.first_name, target.last_name].filter(Boolean).join(" "),
        })}
        description={t("updateDescription")}
        open={updateOpen}
        setOpen={setUpdateOpen}
      >
        <UpdateTargetForm initialData={row.original} setOpen={setUpdateOpen} />
      </RightViewModalNoTrigger>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="flex h-8 w-8 p-0 data-[state=open]:bg-muted"
          >
            <DotsHorizontalIcon className="h-4 w-4" />
            <span className="sr-only">{tTable("openMenu")}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[160px]">
          <DropdownMenuItem
            onClick={() => router.push(`/campaigns/targets/${target?.id}`)}
          >
            {tTable("actions.view")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setUpdateOpen(true)}>
            {tTable("actions.update")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setOpen(true)}>
            {tTable("actions.delete")}
            <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
