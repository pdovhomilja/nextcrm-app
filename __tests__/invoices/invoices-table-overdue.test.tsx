// The red rows in the invoice list follow the rules of the daily overdue job: invoices only, with money still owed,
// due before today's UTC day. The clock is fixed at noon UTC on 1 March 2026.
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { InvoicesTable } from "@/app/[locale]/(routes)/invoices/components/invoices-table";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const YESTERDAY = "2026-02-28T00:00:00.000Z";

// As the page passes them: Prisma decimals arrive as strings.
const row = (fields: Record<string, unknown>) => ({
  id: "i1", number: "1", type: "INVOICE", status: "SENT", issueDate: "2026-02-01T00:00:00.000Z", dueDate: YESTERDAY,
  grandTotal: "100", balanceDue: "100", currency: "USD", account: null, series: null, creditNotes: [], ...fields,
});

function highlighted(fields: Record<string, unknown>, now = "2026-03-01T12:00:00Z") {
  jest.useFakeTimers({ now: new Date(now) });
  try {
    return renderToStaticMarkup(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{}}>
        <InvoicesTable invoices={[row(fields)]} />
      </NextIntlClientProvider>,
    ).includes("bg-red-50");
  } finally {
    jest.useRealTimers();
  }
}

it.each<[string, Record<string, unknown>, boolean]>([
  ["an unpaid invoice due yesterday", {}, true],
  ["one the job has marked", { status: "OVERDUE" }, true],
  ["a part-paid one with money still owed", { status: "PARTIALLY_PAID", balanceDue: "60" }, true],
  ["one due last year", { dueDate: "2025-12-31T00:00:00.000Z" }, true],
  ["a paid one, due yesterday", { status: "PAID", balanceDue: "0" }, false],
  ["a credit note due yesterday", { type: "CREDIT_NOTE" }, false],
  ["a proforma due yesterday", { type: "PROFORMA" }, false],
  ["a draft due yesterday", { status: "DRAFT", number: null }, false],
  ["a disputed one", { status: "DISPUTED" }, false],
  ["one with nothing left to pay", { balanceDue: "0.00" }, false],
  ["a marked one paid since, before the next run", { status: "OVERDUE", balanceDue: "0" }, false],
  ["one covered by a payment and a credit note", { status: "OVERDUE", balanceDue: "60", creditNotes: [{ currency: "USD", grandTotal: "60" }] }, false],
  ["one with a cent left after a credit note", { creditNotes: [{ currency: "USD", grandTotal: "99.99" }] }, true],
  ["one with a credit note in another currency", { creditNotes: [{ currency: "EUR", grandTotal: "100" }] }, true],
  ["one due tomorrow", { dueDate: "2026-03-02T00:00:00.000Z" }, false],
  ["one without a due date", { dueDate: null }, false],
])("%s: %s", (_, fields, red) => {
  expect(highlighted(fields)).toBe(red);
});

it("an invoice due today turns red from the first second of the next UTC day", () => {
  const dueToday = { dueDate: "2026-03-01T00:00:00.000Z" };
  expect(highlighted(dueToday, "2026-03-01T23:59:59Z")).toBe(false);
  expect(highlighted(dueToday, "2026-03-02T00:00:00Z")).toBe(true);
});
