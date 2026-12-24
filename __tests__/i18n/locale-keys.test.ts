import en from "../../locales/en.json";
import cz from "../../locales/cz.json";
import de from "../../locales/de.json";
import nb from "../../locales/nb.json";
import uk from "../../locales/uk.json";
import ar from "../../locales/ar.json";
import sv from "../../locales/sv.json";
import hu from "../../locales/hu.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[path] = value;
    else Object.assign(out, flatten(value, path));
  }
  return out;
}

const english = flatten(en as Tree);
const others: Record<string, Record<string, string>> = {
  cz: flatten(cz as Tree),
  de: flatten(de as Tree),
  nb: flatten(nb as Tree),
  uk: flatten(uk as Tree),
  ar: flatten(ar as Tree),
  sv: flatten(sv as Tree),
  hu: flatten(hu as Tree),
};

// Keys whose value is legitimately the same as English in that language: brand names, codes
// (SKU, IBAN), loanwords that are the normal word there (de "Status", "Dashboard"). Reviewed by hand;
// a missing translation must be translated in the locale file, not added here.
import sameAsEnglish from "./same-as-english.json";
const SAME_AS_ENGLISH: Record<string, string[]> = sameAsEnglish;

describe("locale files", () => {
  test.each(Object.keys(others))("%s has exactly the keys of en.json", (locale) => {
    const keys = Object.keys(others[locale]);
    expect(keys.filter((k) => !(k in english))).toEqual([]);
    expect(Object.keys(english).filter((k) => !(k in others[locale]))).toEqual([]);
  });

  test.each(["en", ...Object.keys(others)])("%s has no empty values", (locale) => {
    const values = locale === "en" ? english : others[locale];
    expect(Object.keys(values).filter((k) => values[k].trim() === "")).toEqual([]);
  });

  test.each(Object.keys(others))("%s translates every key (differs from English)", (locale) => {
    const untranslated = Object.keys(english).filter(
      (k) => others[locale][k] === english[k] && !SAME_AS_ENGLISH[locale].includes(k),
    );
    expect(untranslated).toEqual([]);
  });

  test.each(Object.keys(others))("%s allowlist has no stale entries", (locale) => {
    const stale = SAME_AS_ENGLISH[locale].filter((k) => others[locale][k] !== english[k]);
    expect(stale).toEqual([]);
  });
});
