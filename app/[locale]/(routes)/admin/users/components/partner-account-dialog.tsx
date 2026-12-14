"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AccountSearchCombobox } from "@/components/ui/account-search-combobox";
import { listErrorText } from "@/lib/list-action-error";
import { setPartnerAccount } from "@/actions/admin/users/set-partner-account";

interface Props {
  userId: string;
  partnerAccountId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Admin picks the partner's own company account (read-only for him later). */
export function PartnerAccountDialog({ userId, partnerAccountId, open, onOpenChange }: Props) {
  const t = useTranslations("AdminPage.partnerAccount");
  const tAdmin = useTranslations("AdminPage");
  const tTable = useTranslations("DataTable");
  const router = useRouter();
  const [accountId, setAccountId] = useState(partnerAccountId ?? "");
  const [loading, setLoading] = useState(false);

  const save = async (value: string | null) => {
    setLoading(true);
    try {
      const result = await setPartnerAccount(userId, value);
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
        return;
      }
      toast.success(value ? t("saved") : t("cleared"));
      onOpenChange(false);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tAdmin("users.partnerAccount")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <AccountSearchCombobox value={accountId} onChange={setAccountId} disabled={loading} />
        <DialogFooter>
          <Button variant="outline" disabled={loading || !partnerAccountId} onClick={() => save(null)}>
            {t("clear")}
          </Button>
          <Button disabled={loading || !accountId} onClick={() => save(accountId)}>
            {tAdmin("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
