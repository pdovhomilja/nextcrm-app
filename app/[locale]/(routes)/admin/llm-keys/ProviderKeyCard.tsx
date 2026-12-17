"use client";

import { useState, useTransition } from "react";
import type { ApiKeyProvider } from "@prisma/client";
import type { ProviderStatus } from "../actions/api-keys";
import { upsertSystemApiKey, deleteSystemApiKey } from "../actions/api-keys";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { isolate } from "@/i18n/isolate";

const PROVIDER_META: Record<
  ApiKeyProvider,
  { name: string; envVar: string }
> = {
  OPENAI: { name: "OpenAI", envVar: "OPENAI_API_KEY" },
  FIRECRAWL: { name: "Firecrawl", envVar: "FIRECRAWL_API_KEY" },
  ANTHROPIC: { name: "Anthropic", envVar: "ANTHROPIC_API_KEY" },
  GROQ: { name: "Groq", envVar: "GROQ_API_KEY" },
};

interface ProviderKeyCardProps {
  status: ProviderStatus;
}

export function ProviderKeyCard({ status }: ProviderKeyCardProps) {
  const t = useTranslations("AdminPage.llmKeys");
  const tc = useTranslations("Common");
  const tAct = useTranslations("DataTable.actions");
  const tProv = useTranslations("ProfilePage.llms.providers");
  const [editing, setEditing] = useState(false);
  const [keyValue, setKeyValue] = useState("");
  const [isPending, startTransition] = useTransition();

  const meta = PROVIDER_META[status.provider];

  function handleSave() {
    if (!keyValue.trim()) return;
    startTransition(async () => {
      try {
        await upsertSystemApiKey(status.provider, keyValue.trim());
        setKeyValue("");
        setEditing(false);
        toast.success(isolate(t("keySaved", { name: meta.name }), meta.name));
      } catch {
        toast.error(t("saveFailed"));
      }
    });
  }

  function handleRemove() {
    startTransition(async () => {
      try {
        await deleteSystemApiKey(status.provider);
        toast.success(isolate(t("keyRemoved", { name: meta.name }), meta.name));
      } catch {
        toast.error(t("removeFailed"));
      }
    });
  }

  const isEnv = status.source === "ENV_ACTIVE";
  const isSet = status.source === "SYSTEM_SET";
  const isNotConfigured = status.source === "NOT_CONFIGURED";

  return (
    <Card
      className={cn(
        "w-full",
        isNotConfigured && "border-dashed"
      )}
    >
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">{meta.name}</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">{tProv(`${status.provider}.description`)}</p>
          </div>
          <div className="shrink-0">
            {isEnv && (
              <Badge variant="outline" className="border-amber-500 text-amber-600 bg-amber-500/10">
                {t("envActive")}
              </Badge>
            )}
            {isSet && (
              <Badge variant="outline" className="border-green-500 text-green-600 bg-green-500/10">
                {t("systemWide")}
              </Badge>
            )}
            {isNotConfigured && (
              <Badge variant="outline" className="text-muted-foreground">
                {t("notConfigured")}
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {/* Masked key display */}
        {status.maskedKey && (
          <p className="font-mono text-sm text-muted-foreground">{status.maskedKey}</p>
        )}

        {/* ENV read-only note */}
        {isEnv && (
          <p className="text-xs text-muted-foreground">
            {t.rich("envReadonly", { name: meta.envVar, code: (chunks) => <bdi><code className="bg-muted px-1 rounded">{chunks}</code></bdi> })}
          </p>
        )}

        {/* Edit / Remove for SYSTEM_SET */}
        {isSet && !editing && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditing(true)}
              disabled={isPending}
            >
              {tAct("edit")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={handleRemove}
              disabled={isPending}
            >
              {tc("remove")}
            </Button>
          </div>
        )}

        {/* Add key for NOT_CONFIGURED */}
        {isNotConfigured && !editing && (
          <Button
            variant="outline"
            size="sm"
            className="border-dashed"
            onClick={() => setEditing(true)}
            disabled={isPending}
          >
            {t("addKey")}
          </Button>
        )}

        {/* Inline edit input */}
        {editing && (
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={t("pastePlaceholder")}
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              className="flex-1 font-mono text-sm"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
                if (e.key === "Escape") {
                  setEditing(false);
                  setKeyValue("");
                }
              }}
            />
            <Button size="sm" onClick={handleSave} disabled={isPending || !keyValue.trim()}>
              {tc("save")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditing(false);
                setKeyValue("");
              }}
              disabled={isPending}
            >
              {tc("cancel")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
