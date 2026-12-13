"use client";

import { useState, useRef } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sparkles, CheckCircle, XCircle, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { EnrichFieldSelector } from "../../components/EnrichFieldSelector";
import type { EnrichmentField } from "@/lib/enrichment/types";
import type { StoredEnrichmentResult } from "@/lib/enrichment/types/stored-result";
import { NoApiKeyDialog } from "@/app/components/NoApiKeyDialog";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { isolate } from "@/i18n/isolate";
import { CONTACT_PRESET_FIELDS } from "@/lib/enrichment/presets/contact-fields";
import { fieldLabel } from "@/lib/enrichment/presets/field-label";

type Step = "select" | "progress" | "diff";

interface AgentMessage {
  message: string;
  type: string;
  sourceUrl?: string;
}

interface ContactCurrentData {
  position?: string | null;
  website?: string | null;
  social_linkedin?: string | null;
  social_twitter?: string | null;
  social_facebook?: string | null;
  social_instagram?: string | null;
  description?: string | null;
  office_phone?: string | null;
  mobile_phone?: string | null;
}

interface EnrichContactDrawerProps {
  contactId: string;
  contactEmail: string | null;
  contactCurrentData: ContactCurrentData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplied: () => void;
}

export function EnrichContactDrawer({
  contactId,
  contactEmail,
  contactCurrentData,
  open,
  onOpenChange,
  onApplied,
}: EnrichContactDrawerProps) {
  const t = useTranslations("Enrichment");
  const tTable = useTranslations("DataTable");
  const tCommon = useTranslations("Common");
  const [step, setStep] = useState<Step>("select");
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [result, setResult] = useState<StoredEnrichmentResult | null>(null);
  const [enrichmentId, setEnrichmentId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [selectedApply, setSelectedApply] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [showNoApiKeyDialog, setShowNoApiKeyDialog] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const reset = () => {
    setStep("select");
    setMessages([]);
    setResult(null);
    setEnrichmentId(null);
    setSessionId(null);
    setSelectedApply(new Set());
  };

  const handleClose = (open: boolean) => {
    if (!open) reset();
    onOpenChange(open);
  };

  const handleStart = async (fields: EnrichmentField[]) => {
    setStep("progress");
    setMessages([]);

    const response = await fetch("/api/crm/contacts/enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId, fields }),
    });

    if (!response.ok) {
      const err = await response.json();
      if (response.status === 402 || err.error === "NO_API_KEY") {
        setShowNoApiKeyDialog(true);
        setStep("select");
        return;
      }
      toast.error(err.error ? listErrorText(tTable, err.error) : t("startFailed"));
      setStep("select");
      return;
    }

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value);
      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const event = JSON.parse(line.slice(6));

        if (event.type === "session") {
          setSessionId(event.sessionId);
        } else if (event.type === "agent_progress") {
          setMessages((prev) => [...prev, { message: event.message, type: event.messageType, sourceUrl: event.sourceUrl }]);
          setTimeout(() => scrollRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
        } else if (event.type === "result") {
          setResult(event.result);
          setEnrichmentId(event.enrichmentId);
          const allKeys = new Set(Object.keys(event.result.enrichments));
          setSelectedApply(allKeys);
        } else if (event.type === "complete") {
          setStep("diff");
        } else if (event.type === "error") {
          console.error(event.error);
          toast.error(t("drawer.failed"));
          setStep("select");
        }
      }
    }
  };

  const handleCancel = async () => {
    if (sessionId) {
      await fetch(`/api/crm/contacts/enrich?sessionId=${sessionId}`, { method: "DELETE" });
    }
    reset();
  };

  const handleApply = async () => {
    if (!result || !enrichmentId) return;
    setApplying(true);

    const updates: Record<string, string> = {};
    for (const [fieldName, enrichment] of Object.entries(result.enrichments)) {
      if (selectedApply.has(fieldName) && enrichment.value) {
        updates[fieldName] = String(enrichment.value);
      }
    }

    const res = await fetch(`/api/crm/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enrichmentFields: updates }),
    });

    if (res.ok) {
      toast.success(t("drawer.applied"));
      onApplied();
      handleClose(false);
    } else {
      const err = await res.json();
      toast.error(err.error ? listErrorText(tTable, err.error) : t("drawer.applyFailed"));
    }
    setApplying(false);
  };

  const noEmail = !contactEmail;

  return (
    <>
    <Sheet open={open} onOpenChange={handleClose}>
      <SheetContent className="w-[420px] sm:w-[540px]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-orange-500" />
            {t("withAi")}
          </SheetTitle>
          <SheetDescription>
            {noEmail
              ? t("drawer.addEmail")
              : t("drawer.description")}
          </SheetDescription>
        </SheetHeader>

        {noEmail && (
          <div className="mt-4 text-sm text-muted-foreground">
            {t("drawer.noEmail")}
          </div>
        )}

        {!noEmail && step === "select" && (
          <div className="mt-4">
            <EnrichFieldSelector onStart={handleStart} />
          </div>
        )}

        {step === "progress" && (
          <div className="mt-4 space-y-3">
            <ScrollArea className="h-[400px] pe-4">
              {messages.map((m, i) => (
                <div key={i} className="flex gap-2 text-sm py-1">
                  <span className="text-muted-foreground shrink-0">
                    {m.type === "success" ? "✓" : m.type === "agent" ? "🤖" : "›"}
                  </span>
                  <span className={m.type === "agent" ? "font-medium" : ""}>
                    {m.message}
                    {m.sourceUrl && (
                      <a href={m.sourceUrl} target="_blank" rel="noopener noreferrer"
                        className="ms-1 text-blue-500 inline-flex items-center gap-0.5">
                        <ExternalLink className="h-3 w-3 rtl:-scale-x-100" />
                      </a>
                    )}
                  </span>
                </div>
              ))}
              <div ref={scrollRef} />
            </ScrollArea>
            <Button variant="outline" size="sm" onClick={handleCancel}>
              {tCommon("cancel")}
            </Button>
          </div>
        )}

        {step === "diff" && result && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("drawer.review")}
            </p>
            <ScrollArea className="h-[380px]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-xs">
                    <th className="text-start pb-2 w-6"></th>
                    <th className="text-start pb-2">{t("drawer.field")}</th>
                    <th className="text-start pb-2 text-muted-foreground">{t("drawer.current")}</th>
                    <th className="text-start pb-2">{t("drawer.enriched")}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.enrichments).map(([fieldName, enrichment]) => {
                    const currentValue = (contactCurrentData as Record<string, string | null | undefined>)[fieldName];
                    const percent = `${Math.round(enrichment.confidence * 100)}%`;
                    return (
                      <tr key={fieldName} className="border-t">
                        <td className="py-2">
                          <Checkbox
                            checked={selectedApply.has(fieldName)}
                            onCheckedChange={(checked) => {
                              setSelectedApply((prev) => {
                                const next = new Set(prev);
                                checked ? next.add(fieldName) : next.delete(fieldName);
                                return next;
                              });
                            }}
                          />
                        </td>
                        <td className="py-2 pe-2 font-medium whitespace-nowrap">
                          {fieldLabel(t, CONTACT_PRESET_FIELDS, fieldName)}
                          <div className="text-xs text-muted-foreground font-normal capitalize">
                            {isolate(t("drawer.confidence", { percent }), percent)}
                          </div>
                        </td>
                        <td className="py-2 pe-2 text-muted-foreground max-w-[100px] truncate">
                          {currentValue ?? <span className="italic text-xs">{t("drawer.emptyValue")}</span>}
                        </td>
                        <td className="py-2">
                          <div className="font-medium">{String(enrichment.value)}</div>
                          {enrichment.source && (
                            <a href={enrichment.source} target="_blank" rel="noopener noreferrer"
                              className="text-xs text-blue-500 inline-flex items-center gap-0.5 mt-0.5">
                              <ExternalLink className="h-3 w-3 rtl:-scale-x-100" />
                              {t("drawer.source")}
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollArea>

            <div className="flex gap-2">
              <Button
                className="flex-1"
                disabled={selectedApply.size === 0 || applying}
                onClick={handleApply}
              >
                <CheckCircle className="h-4 w-4 me-1" />
                {applying ? t("drawer.applying") : t("drawer.apply", { count: selectedApply.size })}
              </Button>
              <Button variant="outline" onClick={() => handleClose(false)}>
                <XCircle className="h-4 w-4 me-1" />
                {t("drawer.discard")}
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
    <NoApiKeyDialog open={showNoApiKeyDialog} onClose={() => setShowNoApiKeyDialog(false)} />
    </>
  );
}
