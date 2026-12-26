import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

jest.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/actions/crm/leads/convert-lead-to-deal", () => ({ convertLeadToDeal: jest.fn() }));

import ConvertToDealButton from "@/app/[locale]/(routes)/crm/leads/[leadId]/components/ConvertToDealButton";

it("offers the conversion of a lead without a deal", () => {
  expect(renderToStaticMarkup(<ConvertToDealButton leadId="l1" />)).toContain("convertToDeal");
});

it("links the deal for a user who may open it", () => {
  const html = renderToStaticMarkup(<ConvertToDealButton leadId="l1" opportunityId="o1" canOpenDeal />);
  expect(html).toContain('href="/crm/opportunities/o1"');
});

it("shows nothing when the user may not open the deal", () => {
  expect(renderToStaticMarkup(<ConvertToDealButton leadId="l1" opportunityId="o1" canOpenDeal={false} />)).toBe("");
});
