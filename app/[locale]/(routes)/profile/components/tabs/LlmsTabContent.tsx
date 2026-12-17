"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ApiKeyProvider } from "@prisma/client";
import type { UserProviderStatus } from "../../actions/api-keys";
import {
  upsertUserApiKey,
  deleteUserApiKey,
} from "../../actions/api-keys";

type Props = {
  initialKeys: UserProviderStatus[];
};

const PROVIDER_META: Record<
  ApiKeyProvider,
  { label: string; description: string }
> = {
  OPENAI: {
    label: "OpenAI",
    description: "openai",
  },
  FIRECRAWL: {
    label: "Firecrawl",
    description: "firecrawl",
  },
  ANTHROPIC: {
    label: "Anthropic",
    description: "anthropic",
  },
  GROQ: {
    label: "Groq",
    description: "groq",
  },
};

function ProviderRow({ status }: { status: UserProviderStatus }) {
  const [value, setValue] = useState("");
  const [isPending, startTransition] = useTransition();
  const meta = PROVIDER_META[status.provider];
  const t = useTranslations("ProfilePage.llms");
  const tCommon = useTranslations("Common");

  const handleSave = () => {
    if (!value.trim()) {
      toast.error(t("enterKey"));
      return;
    }
    startTransition(async () => {
      try {
        await upsertUserApiKey(status.provider, value.trim());
        toast.success(t("saved", { provider: meta.label }));
        setValue("");
      } catch {
        toast.error(t("saveFailed", { provider: meta.label }));
      }
    });
  };

  const handleRemove = () => {
    startTransition(async () => {
      try {
        await deleteUserApiKey(status.provider);
        toast.success(t("removed", { provider: meta.label }));
      } catch {
        toast.error(t("removeFailed", { provider: meta.label }));
      }
    });
  };

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-card-foreground">
          {meta.label}
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {t(`providers.${meta.description}` as "providers.openai")}
        </p>
      </div>

      {status.higherTierActive && (
        <p className="text-xs text-muted-foreground mb-3 italic">
          {t("systemKeyActive")}
          {status.maskedKey && (
            <span className="ms-1 font-mono">{status.maskedKey}</span>
          )}
        </p>
      )}

      {!status.higherTierActive && status.maskedKey && (
        <p className="text-xs text-muted-foreground mb-3">
          {t("currentKey")}{" "}
          <span className="font-mono">{status.maskedKey}</span>
        </p>
      )}

      <div className="flex items-center gap-3">
        <Input
          type="password"
          placeholder={t("placeholder", { provider: meta.label })}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={isPending}
          className="max-w-sm"
        />
        <Button
          size="sm"
          onClick={handleSave}
          disabled={isPending}
        >
          {tCommon("save")}
        </Button>
        {status.source === "USER_SET" && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleRemove}
            disabled={isPending}
          >
            {tCommon("remove")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function LlmsTabContent({ initialKeys }: Props) {
  return (
    <div className="space-y-4">
      {initialKeys.map((status) => (
        <ProviderRow key={status.provider} status={status} />
      ))}
    </div>
  );
}
