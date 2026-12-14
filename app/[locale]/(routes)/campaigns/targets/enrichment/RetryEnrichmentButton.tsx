"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { customField } from "@/lib/enrichment/presets/custom-field";

interface RetryEnrichmentButtonProps {
  targetId: string;
  fields: string[];
}

export function RetryEnrichmentButton({ targetId, fields }: RetryEnrichmentButtonProps) {
  const t = useTranslations("Enrichment");
  const tTable = useTranslations("DataTable");
  const [loading, setLoading] = useState(false);

  const handleRetry = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/campaigns/targets/enrich-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetIds: [targetId],
          fields: fields.map((name) => customField(name, `Find ${name}`)),
        }),
      });
      if (res.ok) {
        toast.success(t("jobs.retryQueued"));
      } else {
        const err = await res.json();
        toast.error(err.error ? listErrorText(tTable, err.error) : t("jobs.retryFailed"));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button variant="ghost" size="sm" onClick={handleRetry} disabled={loading}>
      <RotateCcw className={`h-3 w-3 me-1 ${loading ? "animate-spin" : ""}`} />
      {t("jobs.retry")}
    </Button>
  );
}
