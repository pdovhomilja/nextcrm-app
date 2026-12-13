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

import { accountSchema } from "../table-data/schema";
import { useRouter } from "next/navigation";
import AlertModal from "@/components/modals/alert-modal";
import { useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { UpdateAccountForm } from "../components/UpdateAccountForm";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Eye, EyeOff } from "lucide-react";
import { deleteAccount } from "@/actions/crm/accounts/delete-account";
import { watchAccount } from "@/actions/crm/accounts/watch-account";
import { unwatchAccount } from "@/actions/crm/accounts/unwatch-account";
import { listErrorText } from "@/lib/list-action-error";

interface DataTableRowActionsProps<TData> {
  row: Row<TData>;
}

export function DataTableRowActions<TData>({
  row,
}: DataTableRowActionsProps<TData>) {
  const router = useRouter();
  const t = useTranslations("CrmPage");
  const tTable = useTranslations("DataTable");
  const tCommon = useTranslations("Common");
  const account = accountSchema.parse(row.original);

  const [open, setOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [loading, setLoading] = useState(false);


  const onDelete = async () => {
    setLoading(true);
    try {
      const result = await deleteAccount(account.id);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("accounts.deleted"));
      }
    } catch (error) {
      toast.error(t("accounts.deleteFailed"));
    } finally {
      setLoading(false);
      setOpen(false);
      router.refresh();
    }
  };

  const onWatch = async () => {
    setLoading(true);
    try {
      const result = await watchAccount(account.id);
      if (result.error) {
        toast.error(tCommon("error"));
      } else {
        toast.success(t("accounts.watching", { name: account.name }));
      }
    } catch (error) {
      toast.error(tCommon("error"));
      console.log(error);
    } finally {
      setLoading(false);
    }
  };

  const onUnWatch = async () => {
    setLoading(true);
    try {
      const result = await unwatchAccount(account.id);
      if (result.error) {
        toast.error(tCommon("error"));
      } else {
        toast.success(t("accounts.notWatching", { name: account.name }));
      }
    } catch (error) {
      toast.error(tCommon("error"));
      console.log(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AlertModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={onDelete}
        loading={loading}
        description={t("softDeleteDescription")}
      />
      <Sheet open={updateOpen} onOpenChange={setUpdateOpen}>
        <SheetContent className="w-full md:max-w-[771px] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{t("accounts.updateTitle", { name: account.name })}</SheetTitle>
            <SheetDescription>{t("accounts.updateDescription")}</SheetDescription>
          </SheetHeader>
          <div className="mt-6 space-y-4">
            <UpdateAccountForm initialData={row.original} open={setUpdateOpen} />
          </div>
        </SheetContent>
      </Sheet>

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
        <DropdownMenuContent align="end" className="w-[260px]">
          <DropdownMenuItem
            onClick={() => router.push(`/crm/accounts/${account?.id}`)}
          >
            {tTable("actions.view")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setUpdateOpen(true)}>
            {tTable("actions.update")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onWatch}>
            <Eye className="me-2 w-4 h-4" />
            {t("accounts.watch")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onUnWatch}>
            <EyeOff className="me-2 w-4 h-4" />
            {t("accounts.stopWatching")}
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
