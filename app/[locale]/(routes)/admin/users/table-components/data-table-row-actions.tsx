"use client";

import { Row } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { adminUserSchema } from "../table-data/schema";
import { useRouter } from "next/navigation";
import AlertModal from "@/components/modals/alert-modal";
import { useState } from "react";
import { toast } from "sonner";

import { Building2, Copy, Edit, KeyRound, MoreHorizontal, Shield, Trash, UserCheck, UserX } from "lucide-react";
import { deleteUser } from "@/actions/admin/users/delete-user";
import { activateUser } from "@/actions/admin/users/activate-user";
import { deactivateUser } from "@/actions/admin/users/deactivate-user";
import { setUserRole } from "@/actions/admin/users/set-role";
import { revokeUserApiTokens } from "@/actions/admin/users/revoke-api-tokens";
import type { AppRole } from "@/lib/authz";
import { PartnerAccountDialog } from "../components/partner-account-dialog";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";

interface DataTableRowActionsProps<TData> {
  row: Row<TData>;
}

export function DataTableRowActions<TData>({
  row,
}: DataTableRowActionsProps<TData>) {
  const router = useRouter();
  const t = useTranslations("AdminPage.users");
  const tRole = useTranslations("ProfilePage.hero.roles");
  const tTable = useTranslations("DataTable");
  const data = adminUserSchema.parse(row.original);

  const [open, setOpen] = useState(false);
  const [partnerAccountOpen, setPartnerAccountOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const onCopy = (id: string) => {
    navigator.clipboard.writeText(id);
    toast.success(t("idCopied"));
  };

  const onDelete = async () => {
    try {
      setLoading(true);
      const result = await deleteUser(data.id);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      router.refresh();
      toast.success(t("deleted"));
    } catch (error) {
      toast.error(t("deleteFailed"));
    } finally {
      setLoading(false);
      setOpen(false);
    }
  };

  const onActivate = async () => {
    try {
      setLoading(true);
      const result = await activateUser(data.id);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      router.refresh();
      if (result.emailSent) toast.success(t("activated"));
      else toast.warning(t("activatedNoEmail"));
    } catch (error) {
      toast.error(t("activateFailed"));
    } finally {
      setLoading(false);
    }
  };

  const onDeactivate = async () => {
    try {
      setLoading(true);
      const result = await deactivateUser(data.id);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      router.refresh();
      toast.success(t("deactivated"));
    } catch (error) {
      toast.error(t("deactivateFailed"));
    } finally {
      setLoading(false);
    }
  };

  const onRevokeTokens = async () => {
    try {
      setLoading(true);
      const result = await revokeUserApiTokens(data.id);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      toast.success(t("tokensRevoked", { count: result.data?.revoked ?? 0 }));
    } catch (error) {
      toast.error(t("revokeFailed"));
    } finally {
      setLoading(false);
    }
  };

  const onSetRole = async (role: AppRole) => {
    try {
      setLoading(true);
      const result = await setUserRole(data.id, role);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      router.refresh();
      toast.success(t("roleChanged", { role: t(`roleValues.${role}`) }));
    } catch (error) {
      toast.error(t("roleFailed"));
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
      />
      {data.role === "partner" && (
        <PartnerAccountDialog
          userId={data.id}
          partnerAccountId={data.partnerAccountId ?? null}
          open={partnerAccountOpen}
          onOpenChange={setPartnerAccountOpen}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant={"ghost"} className="h-8 w-8 p-0">
            <span className="sr-only">{tTable("openMenu")}</span>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{t("actions")}</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => onCopy(data?.id)}>
            <Copy className="me-2 w-4 h-4" />
            {t("copyId")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => onActivate()}>
            <UserCheck className="me-2 w-4 h-4" />
            {t("activate")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onDeactivate()}>
            <UserX className="me-2 w-4 h-4" />
            {t("deactivate")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onRevokeTokens()}>
            <KeyRound className="me-2 w-4 h-4" />
            {t("revokeTokens")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Shield className="me-2 w-4 h-4" />
              {t("setRole")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => onSetRole("admin")}>
                {tRole("admin")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetRole("manager")}>
                {tRole("manager")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetRole("user")}>
                {tRole("user")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetRole("partner")}>
                {tRole("partner")}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {data.role === "partner" && (
            <DropdownMenuItem onClick={() => setPartnerAccountOpen(true)}>
              <Building2 className="me-2 w-4 h-4" />
              {t("partnerAccount")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setOpen(true)}>
            <Trash className="me-2 w-4 h-4" />
            {tTable("actions.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
