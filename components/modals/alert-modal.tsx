"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

import { Icons } from "../ui/icons";
import { useTranslations } from "next-intl";

interface AlertModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading: boolean;
  title?: string;
  description?: string;
}

const AlertModal = ({
  isOpen,
  onClose,
  onConfirm,
  loading,
  title,
  description,
}: AlertModalProps) => {
  const t = useTranslations();

  const onChange = (open: boolean) => {
    if (!open) {
      onClose();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title ?? t("DataTable.confirm.title")}</DialogTitle>
          <DialogDescription>{description ?? t("DataTable.confirm.description")}</DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button
            type="button"
            disabled={loading}
            variant="outline"
            onClick={onClose}
          >
            {t("Common.cancel")}
          </Button>
          <Button disabled={loading} variant="destructive" onClick={onConfirm}>
            {loading ? <Icons.spinner className="animate-spin" /> : t("DataTable.confirm.continue")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AlertModal;
