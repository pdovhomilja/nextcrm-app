"use client";

import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";

interface NoApiKeyDialogProps {
  open: boolean;
  onClose: () => void;
}

export function NoApiKeyDialog({ open, onClose }: NoApiKeyDialogProps) {
  const router = useRouter();
  const t = useTranslations("Enrichment.noApiKey");
  const tCommon = useTranslations("Common");

  const handleGoToSettings = () => {
    onClose();
    router.push("/profile?tab=llms");
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {t("description")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tCommon("close")}
          </Button>
          <Button onClick={handleGoToSettings}>
            {t("settings")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
