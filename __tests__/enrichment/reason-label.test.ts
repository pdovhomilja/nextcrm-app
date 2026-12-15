import fs from "node:fs";
import { createTranslator } from "next-intl";
import { enrichmentReason, ENRICHMENT_REASONS } from "@/lib/enrichment/reason-label";
import { SEARCH_FAILED } from "@/lib/enrichment/runs";
import { intlLocale } from "@/i18n/intl-locale";
import cz from "@/locales/cz.json";
import en from "@/locales/en.json";

const translator = (locale: "en" | "cz") =>
  createTranslator({ locale: intlLocale(locale), messages: { en, cz }[locale] as never, namespace: "Enrichment" as never }) as never;

describe("the reason of an enrichment run", () => {
  it("is shown in the language of the page", () => {
    expect(enrichmentReason(translator("cz"), SEARCH_FAILED)).toBe("Hledání se nedokončilo. Spusťte ho znovu.");
    expect(enrichmentReason(translator("en"), SEARCH_FAILED)).toBe(SEARCH_FAILED);
    expect(enrichmentReason(translator("cz"), "Contact was archived")).toBe("Kontakt byl archivován");
  });

  it("is shown as stored when it is not one of the fixed texts", () => {
    expect(enrichmentReason(translator("cz"), "Something from outside")).toBe("Something from outside");
    expect(enrichmentReason(translator("cz"), "constructor")).toBe("constructor");
  });

  // The jobs store these reasons as English text in the database; a new one needs a label here
  it("has a label for every fixed reason the enrichment jobs store", () => {
    const files = [
      "inngest/functions/enrich-contact.ts",
      "inngest/functions/enrich-target.ts",
      "inngest/functions/enrich-target-contact.ts",
      "lib/enrichment/e2b/start-check.ts",
      "lib/enrichment/runs.ts",
      "app/api/crm/contacts/enrich/route.ts",
    ];
    const lines = files.flatMap((file) => fs.readFileSync(file, "utf8").split("\n"));
    const stored = lines
      .filter((line) => /skip\(|end\("|reason: "|status: "FAILED", error: "|^export const [A-Z_]+ = "|^const ARCHIVED = "/.test(line))
      .flatMap((line) => Array.from(line.matchAll(/"((?:[^"\\]|\\.)*)"/g), (m) => m[1]))
      .filter((text) => text.length >= 12);
    expect(stored.length).toBeGreaterThan(10);
    expect(stored.filter((text) => !(text in ENRICHMENT_REASONS))).toEqual([]);
  });
});
