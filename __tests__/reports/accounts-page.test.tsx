// The accounts report says, in every language, how many accounts are missing from the top ten and how to write the amount.
let mockLocale = "en";
const mockTag = () => (mockLocale === "cz" ? "cs" : mockLocale); // cz.json holds the messages for cs
jest.mock("next-intl/server", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  return {
    getLocale: async () => mockTag(),
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: mockTag(), messages: jest.requireActual(`@/locales/${mockLocale}.json`), namespace }),
  };
});
jest.mock("@/lib/prisma", () => ({ prismadb: { crm_Accounts: { findMany: jest.fn() } } }));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: async () => ({ id: "u", role: "admin" }), getReportScope: () => ({}) }));
jest.mock("@/components/reports/ReportPageLayout", () => ({ ReportPageLayout: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/components/reports/ReportChart", () => ({ ReportChart: () => null }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { prismadb } from "@/lib/prisma";
import AccountsReportPage from "@/app/[locale]/(routes)/reports/accounts/page";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const shown = async (revenues: string[], locale = "en") => {
  mockLocale = locale;
  (prismadb.crm_Accounts.findMany as jest.Mock).mockResolvedValue(
    revenues.map((annual_revenue, i) => ({ name: `Account ${i}`, annual_revenue, createdAt: new Date("2004-01-15") })),
  );
  const page = await AccountsReportPage({ searchParams: Promise.resolve({}) });
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale={mockTag()} timeZone="UTC" messages={jest.requireActual(`@/locales/${locale}.json`)}>{page}</NextIntlClientProvider>,
  );
  return {
    cells: Array.from(html.matchAll(/<td[^>]*>([^<]*)<\/td>/g)).map((m) => m[1]),
    text: html.replace(/<[^>]*>/g, "|").replaceAll("&#x27;", "'"),
  };
};

it("shows the amounts and no note when every amount is clear", async () => {
  const { cells, text } = await shown(["1.200.000", "12000000", ""]);
  expect(cells).toEqual(["Account 1", "12,000,000", "Account 0", "1,200,000"]);
  expect(text).not.toContain("not listed");
  expect(text).not.toContain("Enter only the number");
});

it.each([
  ["en", 1, "1 account is not listed because its annual revenue is not a clear number. Enter only the number, without thousands separators, for example 1250.50."],
  ["en", 2, "2 accounts are not listed because their annual revenue is not a clear number. Enter only"],
  ["de", 1, "1 Unternehmen fehlt in der Liste, weil sein Jahresumsatz keine eindeutige Zahl ist. Geben Sie nur die Zahl"],
  ["cz", 2, "2 firmy v seznamu chybí, protože jejich roční obrat není jednoznačné číslo. Zadejte jen číslo"],
  ["cz", 5, "5 firem v seznamu chybí, protože jejich roční obrat není jednoznačné číslo. Zadejte jen číslo"],
  ["uk", 1, "1 компанії немає в списку, бо її річний дохід не є однозначним числом. Введіть лише число"],
  ["uk", 5, "5 компаній немає в списку, бо їхній річний дохід не є однозначним числом. Введіть лише число"],
  ["ar", 2, "حسابان غير مدرجين في القائمة لأن إيراداتهما السنوية ليست رقمًا واضحًا. أدخل الرقم فقط"],
  ["hu", 2, "2 cég nem szerepel a listában, mert az éves árbevételük nem egyértelmű szám. Csak a számot adja meg"],
  ["nb", 2, "2 kunder mangler i listen fordi den årlige omsetningen ikke er et entydig tall. Skriv bare tallet"],
  ["sv", 2, "2 företag saknas i listan eftersom den årliga omsättningen inte är ett entydigt tal. Ange bara talet"],
])("says in %s that %d are missing", async (locale, missing, note) => {
  const { cells, text } = await shown(["5000", ...Array(missing).fill("900.000")], locale);
  expect(cells).toHaveLength(2);
  expect(text).toContain(note);
});
