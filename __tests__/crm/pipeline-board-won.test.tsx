// The pipeline board: the button that marks a deal won, what it says afterwards, and the Won column.
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }) }));
const mockRefresh = jest.fn();
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/actions/crm/opportunities/mark-opportunity-won", () => ({ markOpportunityWon: jest.fn() }));
jest.mock("@/actions/crm/opportunities/update-opportunity", () => ({ updateOpportunity: jest.fn() }));
jest.mock("@/actions/crm/opportunity/dashboard/set-inactive", () => ({ setInactiveOpportunity: jest.fn() }));
jest.mock("@/app/[locale]/(routes)/crm/opportunities/components/NewOpportunityForm", () => ({ NewOpportunityForm: () => null }));
type ButtonProps = { "aria-label"?: string; onClick: () => Promise<void> };
const mockButtons: ButtonProps[] = [];
jest.mock("@/components/ui/button", () => ({
  ...jest.requireActual("@/components/ui/button"),
  Button: (props: ButtonProps) => { mockButtons.push(props); return null; },
}));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import cz from "@/locales/cz.json";
import { markOpportunityWon } from "@/actions/crm/opportunities/mark-opportunity-won";
import CRMKanban from "@/app/[locale]/(routes)/crm/dashboard/_components/CRMKanban";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const deal = (id: string, status: string, sales_stage: string, close_date: Date | null) =>
  ({ id, name: `deal-${id}`, status, sales_stage, close_date, budget: 30000, currency: "EUR", description: null });
const stages = [{ id: "s1", name: "New", probability: 10 }, { id: "s2", name: "Signing", probability: 100 }];
const render = (...opportunities: object[]) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="cs" timeZone="Europe/Prague" messages={cz as never}>
      <CRMKanban salesStages={stages as never} opportunities={opportunities as never} crmData={{}} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockButtons.length = 0;
});

it("shows a won deal once, in the Won column, with the day it was won in the app's time zone", () => {
  const html = render(deal("w", "CLOSED", "s1", new Date("2026-12-21T23:30:00Z")), deal("l", "INACTIVE", "s1", null));
  expect(html.split("deal-w")).toHaveLength(2);
  const [, wonColumn] = html.split(">Vyhráno<");
  const [won, lost] = wonColumn.split(">Ztraceno<");
  expect(won).toContain("deal-w");
  expect(won).toContain("Vyhráno dne");
  expect(won).toContain("2026-12-22");
  expect(won).not.toContain("text-red-500");
  expect(lost).toContain("deal-l");
  expect(lost).not.toContain("deal-w");
});

it("shows no date for a won deal that has none", () => {
  expect(render(deal("w", "CLOSED", "s1", null))).not.toContain("Vyhráno dne");
});

it("offers the button on every open deal, the last stage included, and on no other", () => {
  render(deal("a", "ACTIVE", "s1", null), deal("b", "ACTIVE", "s2", null), deal("w", "CLOSED", "s1", null), deal("l", "INACTIVE", "s1", null));
  expect(mockButtons.map((b) => b["aria-label"])).toEqual(["Označit jako vyhranou", "Označit jako vyhranou"]);
});

it.each([
  ["won", { success: true }, "success", "Příležitost byla označena jako vyhraná"],
  ["no permission", { error: "Forbidden" }, "error", cz.DataTable.errors.forbidden],
  ["already lost", { error: "Only an active deal can be marked as won." }, "error", "Jako vyhranou lze označit jen aktivní příležitost."],
  ["quote not approved", { error: "A deal cannot be marked as won while its quote is waiting for approval or was rejected." }, "error", "Příležitost nelze označit jako vyhranou, dokud její nabídka čeká na schválení nebo je zamítnutá."],
  ["a failed save", { error: "Failed to update opportunity" }, "error", "Příležitost se nepodařilo aktualizovat"],
] as const)("says what the server answered: %s", async (_name, answer, kind, text) => {
  (markOpportunityWon as jest.Mock).mockResolvedValue(answer);
  render(deal("a", "ACTIVE", "s1", null));
  await mockButtons[0].onClick();
  expect(markOpportunityWon).toHaveBeenCalledWith("a");
  expect(toast[kind]).toHaveBeenCalledWith(text);
  expect(toast[kind === "success" ? "error" : "success"]).not.toHaveBeenCalled();
  expect(mockRefresh).toHaveBeenCalled();
});

it("says so when the action throws", async () => {
  (markOpportunityWon as jest.Mock).mockRejectedValue(new Error("network"));
  render(deal("a", "ACTIVE", "s1", null));
  await mockButtons[0].onClick();
  expect(toast.error).toHaveBeenCalledWith(cz.Common.somethingWentWrong);
  expect(toast.success).not.toHaveBeenCalled();
});
