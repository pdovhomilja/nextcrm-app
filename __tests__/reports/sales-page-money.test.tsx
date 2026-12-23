// The sales report shows each money amount with its currency once, in every language.
let mockLocale = "cs";
jest.mock("next-intl/server", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  const messages = { cs: jest.requireActual("@/locales/cz.json"), en: jest.requireActual("@/locales/en.json"), ar: jest.requireActual("@/locales/ar.json") };
  return {
    getLocale: async () => mockLocale,
    getTranslations: async (namespace: string) =>
      createTranslator({ locale: mockLocale, messages: messages[mockLocale as keyof typeof messages], namespace }),
  };
});
jest.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
jest.mock("@/lib/currency", () => ({ ...jest.requireActual("@/lib/currency-format"), getDefaultCurrency: async () => "EUR" }));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: async () => ({ id: "u", role: "admin" }), getReportScope: () => ({}) }));
jest.mock("@/components/reports/ReportPageLayout", () => ({ ReportPageLayout: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/components/reports/ReportChart", () => ({ ReportChart: () => null }));
jest.mock("@/components/reports/ForecastTable", () => ({ ForecastTable: () => null }));
jest.mock("@/actions/reports/sales", () => ({
  getRevenue: async () => 375015,
  getPipelineValue: async () => 1200,
  getForecastByMonth: async () => [],
  getOppsByStage: async () => [],
  getOppsByMonth: async () => [],
  getWinLossRate: async () => ({ rate: 50 }),
  getAvgDealSize: async () => 99,
  getSalesCycleLength: async () => 10,
}));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SalesReportPage from "@/app/[locale]/(routes)/reports/sales/page";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const revenueShown = async (locale: string) => {
  mockLocale = locale;
  const html = renderToStaticMarkup(await SalesReportPage({ searchParams: Promise.resolve({}) }));
  return html.match(/<p class="text-2xl font-bold mt-1">([^<]*)<\/p>/)![1];
};

it.each([
  ["cs", "375 015 €"],
  ["en", "€375,015"],
  ["ar", "‏375,015 €"],
])("shows the revenue in %s with one currency mark", async (locale, expected) => {
  expect(await revenueShown(locale)).toBe(expected);
});
