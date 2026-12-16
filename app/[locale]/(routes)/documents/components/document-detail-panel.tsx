"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ProcessingStatusBadge } from "./processing-status-badge";
import { getDocumentVersions } from "@/actions/documents/get-document-versions";
import { retryEnrichment } from "@/actions/documents/retry-enrichment";
import { toast } from "sonner";
import { format } from "date-fns";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { DocumentRow } from "../data/schema";

interface DocumentDetailPanelProps {
  document: DocumentRow | null;
  open: boolean;
  onClose: () => void;
}

export function DocumentDetailPanel({
  document,
  open,
  onClose,
}: DocumentDetailPanelProps) {
  const [versions, setVersions] = useState<
    { id: string; version: number; createdAt: Date | null; size: number | null; created_by: { name: string | null } | null }[]
  >([]);
  const locale = useLocale();
  const t = useTranslations("DocumentDetail");
  const tType = useTranslations("DocumentsPage.type");
  const router = useRouter();

  useEffect(() => {
    if (document?.id && open) {
      getDocumentVersions(document.id).then(setVersions).catch(() => {});
    }
  }, [document?.id, open]);

  if (!document) return null;

  const handleRetry = async () => {
    try {
      await retryEnrichment(document.id);
      toast.success(t("retried"));
      router.refresh();
    } catch {
      toast.error(t("retryFailed"));
    }
  };

  return (
    <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <SheetContent className="w-[400px] sm:w-[540px] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-start">{document.document_name}</SheetTitle>
        </SheetHeader>

        <div className="space-y-6 mt-6">
          {/* Status */}
          <div className="flex items-center gap-2">
            <ProcessingStatusBadge status={document.processing_status} />
            {document.processing_status === "FAILED" && (
              <Button variant="outline" size="sm" onClick={handleRetry}>
                {t("retry")}
              </Button>
            )}
          </div>

          {/* Summary */}
          {document.summary && (
            <div>
              <h4 className="text-sm font-medium mb-1">{t("summary")}</h4>
              <p className="text-sm text-muted-foreground">{document.summary}</p>
            </div>
          )}

          <Separator />

          {/* Metadata */}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-muted-foreground">{t("type")}</span>
              <div>
                <Badge variant="outline">{tType(document.document_system_type ?? "OTHER")}</Badge>
              </div>
            </div>
            <div>
              <span className="text-muted-foreground">{t("version")}</span>
              <div>{document.version}</div>
            </div>
            <div>
              <span className="text-muted-foreground">{t("created")}</span>
              <div>{document.createdAt ? format(new Date(document.createdAt), "PP", { locale: dateFnsLocale(locale) }) : "—"}</div>
            </div>
            <div>
              <span className="text-muted-foreground">{t("account")}</span>
              <div>{document.accounts?.[0]?.account?.name ?? "—"}</div>
            </div>
          </div>

          <Separator />

          {/* Version History */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-medium">{t("versionHistory")}</h4>
            </div>
            <div className="space-y-2">
              {versions.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between text-sm py-1"
                >
                  <div className="flex items-center gap-2">
                    {v.version === document.version && (
                      <Badge variant="default" className="text-xs">
                        {t("current")}
                      </Badge>
                    )}
                    <span>{t("versionN", { version: v.version })}</span>
                  </div>
                  <span className="text-muted-foreground text-xs">
                    {v.createdAt ? format(new Date(v.createdAt), "PP", { locale: dateFnsLocale(locale) }) : ""}{" "}
                    {v.created_by?.name ? t("by", { name: v.created_by.name }) : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
