"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { EnrichFieldSelector } from "./EnrichFieldSelector";
import type { EnrichmentField } from "@/lib/enrichment/types";
import { BULK_DEFAULTS, BULK_TARGET_FIELDS, CONTACTS_OPTION } from "@/lib/enrichment/presets/target-fields";
import { NoApiKeyDialog } from "@/app/components/NoApiKeyDialog";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";


interface BulkEnrichTargetsModalProps {
  targetIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BulkEnrichTargetsModal({ targetIds, open, onOpenChange }: BulkEnrichTargetsModalProps) {
  const t = useTranslations("Enrichment");
  const tList = useTranslations("CampaignsPage.targets");
  const tTable = useTranslations("DataTable");
  const [loading, setLoading] = useState(false);
  const [showNoApiKeyDialog, setShowNoApiKeyDialog] = useState(false);

  const handleStart = async (fields: EnrichmentField[]) => {
    setLoading(true);
    try {
      const res = await fetch("/api/campaigns/targets/enrich-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetIds, fields }),
      });
      if (res.ok) {
        toast.success(t("bulk.targetsStarted", { count: targetIds.length }));
        onOpenChange(false);
      } else {
        const err = await res.json();
        if (res.status === 402 || err.error === "NO_API_KEY") {
          setShowNoApiKeyDialog(true);
        } else {
          toast.error(err.error ? listErrorText(tTable, err.error) : t("bulk.failed"));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{tList("enrichSelected", { count: targetIds.length })}</DialogTitle>
          <DialogDescription>
            {t("bulk.description")}
          </DialogDescription>
        </DialogHeader>
        <EnrichFieldSelector
          onStart={handleStart}
          loading={loading}
          presetFields={BULK_TARGET_FIELDS}
          defaultSelected={BULK_DEFAULTS}
          contactsOption={CONTACTS_OPTION}
        />
      </DialogContent>
    </Dialog>
    <NoApiKeyDialog open={showNoApiKeyDialog} onClose={() => setShowNoApiKeyDialog(false)} />
    </>
  );
}
