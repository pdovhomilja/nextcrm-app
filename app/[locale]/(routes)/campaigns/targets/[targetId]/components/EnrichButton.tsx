"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

interface EnrichButtonProps {
  targetId: string;
}

export function EnrichButton({ targetId }: EnrichButtonProps) {
  const t = useTranslations("Enrichment");
  const [loading, setLoading] = useState(false);

  async function handleEnrich() {
    setLoading(true);
    try {
      const res = await fetch(`/api/crm/targets/${targetId}/enrich`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      if (!res.ok) throw new Error(await res.text());
      toast.success(t("started"));
    } catch {
      toast.error(t("startFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleEnrich}
      disabled={loading}
      title={t("withAi")}
    >
      <Sparkles className="h-4 w-4 me-1 text-orange-500" />
      {loading ? t("starting") : t("withAi")}
    </Button>
  );
}
