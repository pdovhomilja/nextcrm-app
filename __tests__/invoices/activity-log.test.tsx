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

function htmlOf(locale: string, entry: { meta?: object }) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale === "cz" ? "cs" : locale} messages={require(`@/locales/${locale}.json`)}>
      <ActivityLog activities={[{ ...activity, ...entry }] as React.ComponentProps<typeof ActivityLog>["activities"]} />
    </NextIntlClientProvider>,
  );
}

it.each([
  ["en", "PDF regenerated", "Previous file: <bdi>invoices/i1.pdf</bdi>", "New file: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["cz", "PDF znovu vygenerováno", "Původní soubor: <bdi>invoices/i1.pdf</bdi>", "Nový soubor: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["de", "PDF neu erzeugt", "Vorherige Datei: <bdi>invoices/i1.pdf</bdi>", "Neue Datei: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["uk", "PDF створено повторно", "Попередній файл: <bdi>invoices/i1.pdf</bdi>", "Новий файл: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["nb", "PDF generert på nytt", "Forrige fil: <bdi>invoices/i1.pdf</bdi>", "Ny fil: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["ar", "أُعيد إنشاء ملف PDF", "الملف السابق: <bdi>invoices/i1.pdf</bdi>", "الملف الجديد: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["sv", "PDF genererad på nytt", "Föregående fil: <bdi>invoices/i1.pdf</bdi>", "Ny fil: <bdi>invoices/i1/v2.pdf</bdi>"],
  ["hu", "A PDF újra elkészült", "Előző fájl: <bdi>invoices/i1.pdf</bdi>", "Új fájl: <bdi>invoices/i1/v2.pdf</bdi>"],
])("the history shows who regenerated a PDF, when, and both files (%s)", (locale, ...shown) => {
  const html = htmlOf(locale, {});
  for (const part of [...shown, "Jana Vzorová", "2026"]) expect(html).toContain(part);
});

it("shows only the new file when the invoice had no PDF before", () => {
  const html = htmlOf("en", { meta: { previousKey: null, key: "invoices/i1/v2.pdf" } });
  expect(html).toContain("New file: <bdi>invoices/i1/v2.pdf</bdi>");
  expect(html).not.toContain("Previous file");
});

it("shows the new status when the system marked the invoice overdue", () => {
  const html = htmlOf("en", { action: "STATUS_CHANGED", meta: { from: "SENT", to: "OVERDUE" }, actor: null } as object);
  expect(html).toContain("Status changed");
  expect(html).toContain("Overdue");
  expect(html).not.toContain(" · ");
  expect(html).not.toMatch(/<p[ >](?:(?!<\/p>).)*<div/); // the badge is a div: inside a p it breaks hydration
});

it("shows that a recurring invoice created the draft, without a person", () => {
  const html = htmlOf("en", { action: "CREATED_BY_SCHEDULE", meta: { scheduleId: "s1", scheduledFor: "2027-01-31" }, actor: null } as object);
  expect(html).toContain("Created by the recurring invoice");
  expect(html).not.toContain(" · ");
});

it.each([
  ["en", "Payment recorded"],
  ["cz", "Platba zaznamenána"],
  ["de", "Zahlung erfasst"],
  ["uk", "Платіж записано"],
  ["nb", "Betaling registrert"],
  ["ar", "تم تسجيل الدفعة"],
  ["sv", "Betalning registrerad"],
  ["hu", "A befizetés rögzítve"],
])("shows a payment entry in the viewer's language (%s)", (locale, label) => {
  expect(htmlOf(locale, { action: "PAYMENT_ADDED" } as object)).toContain(label);
});

it("shows the date in the app time zone as YYYY-MM-DD HH:mm", () => {
  expect(htmlOf("en", {})).toContain("2026-12-14 10:30");
});

it.each([
  ["en", "Payment reminder sent"],
  ["cz", "Upomínka odeslána"],
  ["de", "Zahlungserinnerung gesendet"],
  ["uk", "Нагадування про оплату надіслано"],
  ["nb", "Betalingspåminnelse sendt"],
  ["ar", "أُرسل تذكير بالدفع"],
  ["sv", "Betalningspåminnelse skickad"],
  ["hu", "Fizetési emlékeztető elküldve"],
])("names a payment reminder (%s)", (locale, text) => {
  expect(htmlOf(locale, { action: "REMINDER_SENT", meta: { day: 3 }, actor: null } as object)).toContain(text);
});
