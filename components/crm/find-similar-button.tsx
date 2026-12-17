"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SimilarRecordsDrawer } from "@/components/crm/similar-records-drawer";

type EntityType = "account" | "contact" | "lead" | "opportunity";

interface FindSimilarButtonProps {
  entityType: EntityType;
  recordId: string;
}

export function FindSimilarButton({ entityType, recordId }: FindSimilarButtonProps) {
  const t = useTranslations("CrmSimilar");
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("findSimilar")}
      </Button>
      <SimilarRecordsDrawer
        entityType={entityType}
        recordId={recordId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
