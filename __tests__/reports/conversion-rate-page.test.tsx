// The conversion rate as both report screens show it, in every language: what is counted, and no rate without leads.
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
jest.mock("@/lib/prisma", () => ({
  prismadb: { crm_Leads: { findMany: async () => [], count: jest.fn() }, crm_Contacts: { findMany: async () => [] } },
}));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: async () => ({ id: "u", role: "admin" }), getReportScope: () => ({}) }));
jest.mock("@/components/reports/ReportPageLayout", () => ({ ReportPageLayout: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/components/reports/ReportChart", () => ({ ReportChart: () => null }));
jest.mock("@/components/reports/ReportTable", () => ({ ReportTable: () => null }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { prismadb } from "@/lib/prisma";
import { KPICard } from "@/components/reports/KPICard";
import LeadsReportPage from "@/app/[locale]/(routes)/reports/leads/page";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const texts = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter(Boolean);
const report = async (leads: number, converted: number, locale = "en") => {
  mockLocale = locale;
  (prismadb.crm_Leads.count as jest.Mock).mockImplementation(async ({ where }) => (where.converted_opportunity_id ? converted : leads));
  return texts(renderToStaticMarkup((await LeadsReportPage({ searchParams: Promise.resolve({}) })) as React.ReactElement));
};
const card = (value: number | null) =>
  texts(renderToStaticMarkup(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={jest.requireActual("@/locales/en.json")}>
      <KPICard kpi={{ label: "conversionRate", value, previousValue: 0, changePercent: 0, sparkline: [], href: "/reports/leads" }} dateParams="" />
    </NextIntlClientProvider>,
  ));

it("shows the rate, the numbers behind it and what is counted", async () => {
  expect(await report(3, 1)).toEqual([
    "Conversion Rate", "33%", "1 / 3 converted",
    "Leads created in this period that were converted with “Convert to deal”. Opportunities added in any other way are not counted.",
  ]);
  expect(card(33)).toEqual(["Conversion Rate", "0%", "33%"]);
});

it("shows 0% when no lead was converted, and a dash when there are no leads", async () => {
  expect((await report(3, 0))[1]).toBe("0%");
  expect((await report(0, 0))[1]).toBe("—");
  expect(card(0)[2]).toBe("0%");
  expect(card(null)[2]).toBe("—");
});

// The hint names the button, so it must use the words that are on it.
it.each(["en", "cz", "de", "uk", "nb", "ar", "sv", "hu"])("names the button as the lead page does in %s", async (locale) => {
  const button = jest.requireActual(`@/locales/${locale}.json`).CrmLeadDetail.convertToDeal;
  expect((await report(3, 1, locale)).at(-1)).toContain(button);
});
