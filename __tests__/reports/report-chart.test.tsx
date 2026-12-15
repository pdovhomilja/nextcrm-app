// Report charts must draw their axis labels and the pie legend must name its slices.
// The chart is rendered for real; only Recharts' ResponsiveContainer gets a fixed size (no layout in jest).
jest.mock("recharts", () => {
  const actual = jest.requireActual("recharts");
  const { cloneElement } = jest.requireActual("react");
  return { ...actual, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => cloneElement(children, { width: 600, height: 300 }) };
});

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import cz from "@/locales/cz.json";
import en from "@/locales/en.json";
import { ReportChart } from "@/components/reports/ReportChart";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const render = (node: React.ReactNode, locale = "en", messages: object = en) =>
  renderToStaticMarkup(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>{node}</NextIntlClientProvider>);

const ticks = (html: string) =>
  Array.from(html.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)).map((m) => m[1]);

const data = [
  { name: "Prospecting", Number: 12000 },
  { name: "Closed won", Number: 3000 },
];

describe("ReportChart", () => {
  it("draws category names and numbers on a vertical bar chart", () => {
    const shown = ticks(render(<ReportChart data={data} titleKey="oppsByStage" />));
    expect(shown).toEqual(expect.arrayContaining(["Prospecting", "Closed won", "12,000"]));
  });

  it("draws category names and numbers on a horizontal bar chart", () => {
    const shown = ticks(render(<ReportChart data={data} titleKey="oppsByStage" layout="horizontal" />));
    expect(shown).toEqual(expect.arrayContaining(["Prospecting", "Closed won", "12,000"]));
  });

  it("writes the axis numbers the way the language does", () => {
    const shown = ticks(render(<ReportChart data={data} titleKey="oppsByStage" />, "cs", cz));
    expect(shown).toContain("12 000");
  });

  it("names each slice in the pie legend", () => {
    const html = render(<ReportChart data={[{ name: "Admin", Number: 2 }, { name: "Member", Number: 5 }]} titleKey="usersByRole" type="pie" />);
    const legend = html.slice(html.indexOf("recharts-legend-wrapper"));
    expect(legend).toContain("Admin");
    expect(legend).toContain("Member");
  });
});
