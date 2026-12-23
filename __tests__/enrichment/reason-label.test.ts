import { createTranslator } from "next-intl";
import { enrichmentReason } from "@/lib/enrichment/reason-label";
import { REASONS } from "@/lib/enrichment/runs";
import { intlLocale } from "@/i18n/intl-locale";
import cz from "@/locales/cz.json";
import en from "@/locales/en.json";
import de from "@/locales/de.json";
import uk from "@/locales/uk.json";
import nb from "@/locales/nb.json";
import ar from "@/locales/ar.json";
import sv from "@/locales/sv.json";
import hu from "@/locales/hu.json";

const locales = { en, cz, de, uk, nb, ar, sv, hu };

const translator = (locale: "en" | "cz") =>
  createTranslator({ locale: intlLocale(locale), messages: { en, cz }[locale] as never, namespace: "Enrichment" as never }) as never;

describe("the reason of an enrichment run", () => {
  it("is shown in the language of the page", () => {
    expect(enrichmentReason(translator("cz"), REASONS.searchFailed)).toBe("Hledání se nedokončilo. Spusťte ho znovu.");
    expect(enrichmentReason(translator("en"), REASONS.searchFailed)).toBe(REASONS.searchFailed);
    expect(enrichmentReason(translator("cz"), REASONS.contactArchived)).toBe("Kontakt byl archivován");
  });

  it("is shown as stored when it is not one of the fixed texts", () => {
    expect(enrichmentReason(translator("cz"), "Something from outside")).toBe("Something from outside");
    expect(enrichmentReason(translator("cz"), "constructor")).toBe("constructor");
  });

  it("names the Firecrawl and OpenAI keys when the contact job has no keys", () => {
    expect(enrichmentReason(translator("cz"), REASONS.noContactKeys)).toBe("Chybí klíč API pro Firecrawl nebo OpenAI. Přidejte ho v administraci nebo ve svém profilu.");
    expect(enrichmentReason(translator("en"), REASONS.noAnthropicKey)).toBe("No Anthropic API key is set. Add one in the administration or in your profile.");
  });

  // The jobs store these reasons as English text in the database; a new one needs a label in every language
  it.each(Object.entries(locales))("has a label in %s for every fixed reason the enrichment jobs store", (_, messages) => {
    expect(Object.keys(messages.Enrichment.reasons).sort()).toEqual(Object.keys(REASONS).sort());
  });
});
