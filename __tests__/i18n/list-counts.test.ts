import fs from "node:fs";
import { createTranslator } from "next-intl";
import { intlLocale, type AppLocale } from "@/i18n/intl-locale";

const text = (locale: AppLocale, key: string, values: Record<string, number>) => {
  const messages = JSON.parse(fs.readFileSync(`locales/${locale}.json`, "utf8"));
  return (createTranslator({ locale: intlLocale(locale), messages }) as unknown as (k: string, v: object) => string)(key, values);
};

it.each<[AppLocale, number, string]>([
  ["cz", 1, "Vybráno 0 z 1 řádku."],
  ["cz", 3, "Vybráno 0 z 3 řádků."],
  ["cz", 21, "Vybráno 0 z 21 řádků."],
  ["de", 1, "0 von 1 Zeile ausgewählt."],
  ["uk", 1, "Вибрано 0 з 1 рядка."],
  ["uk", 3, "Вибрано 0 з 3 рядків."],
  ["uk", 21, "Вибрано 0 з 21 рядка."],
  ["nb", 3, "0 av 3 rader valgt."],
  ["ar", 1, "تم تحديد 0 من صف واحد."],
  ["ar", 2, "تم تحديد 0 من صفين."],
  ["ar", 5, "تم تحديد 0 من 5 صفوف."],
  ["ar", 21, "تم تحديد 0 من 21 صفًا."],
  ["ar", 100, "تم تحديد 0 من 100 صف."],
  ["sv", 1, "0 av 1 rad vald."],
  ["sv", 3, "0 av 3 rader valda."],
  ["hu", 3, "3 sorból 0 kijelölve."],
])("selected rows in %s of %i", (locale, total, expected) => {
  expect(text(locale, "DataTable.rowsSelected", { selected: 0, total })).toBe(expected);
});

it.each([[1, "Obohatit 1 kontakt"], [2, "Obohatit 2 kontakty"], [4, "Obohatit 4 kontakty"], [5, "Obohatit 5 kontaktů"]])(
  "enrich %i contacts in Czech", (count, expected) => {
    expect(text("cz", "CrmPage.contacts.enrichSelected", { count })).toBe(expected);
  });

it.each<[AppLocale, number, string]>([
  ["en", 1, "1 enrichment job"],
  ["en", 2, "2 enrichment jobs"],
  ["cz", 1, "1 úloha obohacení"],
  ["cz", 3, "3 úlohy obohacení"],
  ["cz", 5, "5 úloh obohacení"],
  ["uk", 5, "5 завдань збагачення"],
  ["ar", 2, "مهمتا إثراء"],
  ["ar", 11, "11 مهمة إثراء"],
  ["sv", 1, "1 berikningsjobb"],
  ["sv", 5, "5 berikningsjobb"],
  ["hu", 1, "1 adatkiegészítési feladat"],
  ["hu", 5, "5 adatkiegészítési feladat"],
])("enrichment jobs in %s: %i", (locale, count, expected) => {
  expect(text(locale, "Enrichment.jobs.count", { count })).toBe(expected);
});

it.each([[1, "Smazán 1 dokument"], [2, "Smazány 2 dokumenty"], [5, "Smazáno 5 dokumentů"]])(
  "delete %i documents in Czech", (count, expected) => {
    expect(text("cz", "DocumentsPage.batch.deleted", { count })).toBe(expected);
  });

it.each<[AppLocale, number, string]>([
  ["en", 0, "Start Enrichment"],
  ["en", 1, "Start Enrichment (1 field)"],
  ["en", 5, "Start Enrichment (5 fields)"],
  ["cz", 0, "Spustit obohacení"],
  ["cz", 1, "Spustit obohacení (1 pole)"],
  ["cz", 3, "Spustit obohacení (3 pole)"],
  ["cz", 5, "Spustit obohacení (5 polí)"],
  ["de", 0, "Anreicherung starten"],
  ["uk", 0, "Почати збагачення"],
  ["nb", 0, "Start beriking"],
  ["ar", 0, "بدء الإثراء"],
  ["ar", 2, "بدء الإثراء (حقلان)"],
  ["sv", 0, "Starta berikning"],
  ["sv", 1, "Starta berikning (1 fält)"],
  ["sv", 5, "Starta berikning (5 fält)"],
  ["hu", 0, "Adatkiegészítés indítása"],
  ["hu", 5, "Adatkiegészítés indítása (5 mező)"],
])("start button in %s with %i fields", (locale, count, expected) => {
  expect(text(locale, "Enrichment.fields.start", { count })).toBe(expected);
});
