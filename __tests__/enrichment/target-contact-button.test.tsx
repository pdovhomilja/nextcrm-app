// Which contact people of a target offer the Enrich button.
import React from "react";
(global as { React?: typeof React }).React = React;
import { renderToStaticMarkup } from "react-dom/server";

jest.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
jest.mock("sonner", () => ({ toast: {} }));

import { TargetContactsTable } from "@/app/[locale]/(routes)/campaigns/targets/[targetId]/components/TargetContactsTable";

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);

it.each([
  ["PENDING", 0, true], ["FAILED", 0, true], ["COMPLETED", 0, false],
  ["RUNNING", 23, false], ["RUNNING", 25, true],
])("%s for %d hours: %s", (enrichStatus, hours, offered) => {
  const contact = { id: "c1", name: "Eva", email: null, title: null, phone: null, linkedinUrl: null, source: "manual", enrichStatus, updatedAt: hoursAgo(hours) };
  expect(renderToStaticMarkup(<TargetContactsTable targetId="t1" contacts={[contact]} />).includes(">enrich<")).toBe(offered);
});
