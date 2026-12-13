import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { ActivityLog } from "@/app/[locale]/(routes)/invoices/[invoiceId]/components/activity-log";

(global as { React?: typeof React }).React = React;

const activity = {
  id: "a1",
  action: "PDF_REGENERATED",
  meta: { previousKey: "invoices/i1.pdf", key: "invoices/i1/v2.pdf" },
  createdAt: "2026-12-14T09:30:00.000Z",
  actor: { name: "Jana Vzorová" },
};

function textOf(locale: string, entry: { meta?: object }) {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale={locale === "cz" ? "cs" : locale} messages={require(`@/locales/${locale}.json`)}>
      <ActivityLog activities={[{ ...activity, ...entry }] as React.ComponentProps<typeof ActivityLog>["activities"]} />
    </NextIntlClientProvider>,
  );
  return html.replace(/<br\/>/g, "\n").replace(/<[^>]+>/g, "");
}

it.each([
  ["en", "PDF regenerated", "Previous file: invoices/i1.pdf", "New file: invoices/i1/v2.pdf"],
  ["cz", "PDF znovu vygenerováno", "Původní soubor: invoices/i1.pdf", "Nový soubor: invoices/i1/v2.pdf"],
  ["de", "PDF neu erzeugt", "Vorherige Datei: invoices/i1.pdf", "Neue Datei: invoices/i1/v2.pdf"],
  ["uk", "PDF створено повторно", "Попередній файл: invoices/i1.pdf", "Новий файл: invoices/i1/v2.pdf"],
  ["nb", "PDF generert på nytt", "Forrige fil: invoices/i1.pdf", "Ny fil: invoices/i1/v2.pdf"],
  ["ar", "أُعيد إنشاء ملف PDF", "الملف السابق: invoices/i1.pdf", "الملف الجديد: invoices/i1/v2.pdf"],
])("the history shows who regenerated a PDF, when, and both files (%s)", (locale, ...shown) => {
  const text = textOf(locale, {});
  for (const part of [...shown, "Jana Vzorová", "2026"]) expect(text).toContain(part);
});

it("shows only the new file when the invoice had no PDF before", () => {
  const text = textOf("en", { meta: { previousKey: null, key: "invoices/i1/v2.pdf" } });
  expect(text).toContain("New file: invoices/i1/v2.pdf");
  expect(text).not.toContain("Previous file");
});
