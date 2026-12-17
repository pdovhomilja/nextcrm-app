"use client";

import { useSearchParams, useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { isolate } from "@/i18n/isolate";
import { EntityResultSection } from "@/components/fulltext-search/entity-result-section";
import {
  unifiedSearch,
  type UnifiedSearchResults,
} from "@/actions/fulltext/unified-search";

// Labels come from the ModuleMenu namespace
const ENTITY_LABEL_KEYS = {
  accounts: "crm.accounts",
  contacts: "crm.contacts",
  leads: "crm.leads",
  opportunities: "crm.opportunities",
  projects: "projects",
  tasks: "tasks",
  users: "reportsMenu.users",
  documents: "documents",
} as const satisfies Record<keyof UnifiedSearchResults, string>;

const ENTITY_ORDER: (keyof UnifiedSearchResults)[] = [
  "accounts",
  "contacts",
  "leads",
  "opportunities",
  "projects",
  "tasks",
  "users",
  "documents",
];

export default function SearchResult() {
  const t = useTranslations("SearchPage");
  const tMenu = useTranslations("ModuleMenu");
  const searchParams = useSearchParams();
  const params = useParams();
  const query = searchParams?.get("q") ?? "";
  const locale = (params?.locale as string) ?? "en";

  const [results, setResults] = useState<UnifiedSearchResults | null>(null);
  // Key of the last finished search; loading while it differs from the current one
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const searchKey = `${locale}:${query.trim()}`;
  const isLoading = loadedKey !== searchKey;

  useEffect(() => {
    if (!query || query.trim().length < 2) return;
    let cancelled = false;
    unifiedSearch(query.trim(), locale)
      .then((res) => {
        if (cancelled) return;
        if ("error" in res) {
          console.error("[UNIFIED_SEARCH]", res.error);
          return;
        }
        setResults(res);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (!cancelled) setLoadedKey(searchKey);
      });
    return () => {
      cancelled = true;
    };
  }, [query, locale, searchKey]);

  if (!query)
    return <p className="text-muted-foreground">{t("enterTerm")}</p>;

  if (query.trim().length < 2)
    return (
      <p className="text-muted-foreground text-sm">
        {t("minChars")}
      </p>
    );

  if (isLoading)
    return (
      <div className="flex flex-col gap-4">
        {ENTITY_ORDER.map((key) => (
          <div key={key} className="h-16 rounded-md bg-muted animate-pulse" />
        ))}
      </div>
    );

  if (!results) return null;

  const hasAnyResults = ENTITY_ORDER.some((key) => results[key].length > 0);

  if (!hasAnyResults)
    return (
      <p className="text-muted-foreground">
        {isolate(t("noResults", { query }), query)}
      </p>
    );

  return (
    <div className="flex flex-col gap-6">
      {ENTITY_ORDER.map((key) => (
        <EntityResultSection
          key={key}
          label={tMenu(ENTITY_LABEL_KEYS[key])}
          results={results[key]}
        />
      ))}
    </div>
  );
}
