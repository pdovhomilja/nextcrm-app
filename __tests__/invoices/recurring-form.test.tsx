/** The form for a recurring invoice: what it says about the dates, what it sends, and what it does with a refusal. */
const push = jest.fn();
// No jsdom here: the component is called as a function, so useState only has to hold its first value.
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => [typeof initial === "function" ? initial() : initial, jest.fn()],
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: jest.fn(), back: jest.fn() }) }));
jest.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: { dates: string }) => (values ? `${key}: ${values.dates}` : key),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/components/ui/account-search-combobox", () => ({ AccountSearchCombobox: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/line-items-editor", () => ({ LineItemsEditor: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/totals-panel", () => ({ TotalsPanel: () => null }));
jest.mock("@/actions/invoices/invoice-schedules", () => ({
  createInvoiceSchedule: jest.fn(),
  updateInvoiceSchedule: jest.fn(),
  setInvoiceSchedulePaused: jest.fn(),
  deleteInvoiceSchedule: jest.fn(),
}));

import * as React from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  deleteInvoiceSchedule,
  setInvoiceSchedulePaused,
  updateInvoiceSchedule,
} from "@/actions/invoices/invoice-schedules";
import { ScheduleActions } from "@/app/[locale]/(routes)/invoices/recurring/components/schedule-actions";
import { ScheduleForm } from "@/app/[locale]/(routes)/invoices/recurring/components/schedule-form";

(global as { React?: typeof React }).React = React;

type Element = ReactElement<{ children?: ReactNode; onClick?: () => unknown; id?: string; disabled?: boolean }>;
function all(node: ReactNode, match: (el: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap((child) => all(child, match));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as Element;
  return [...(match(el) ? [el] : []), ...all(el.props.children, match)];
}
const buttons = (node: ReactNode) => all(node, (el) => el.type === Button);
const settle = () => new Promise((resolve) => setTimeout(resolve));

type Initial = NonNullable<ComponentProps<typeof ScheduleForm>["initialData"]>;
const initialData: Initial = {
  id: "s1", datesFixed: false, accountId: "a1", seriesId: null, currency: "USD", frequency: "MONTHLY",
  startDate: "2026-08-31", endDate: "", publicNotes: "", internalNotes: "",
  lineItems: [
    { productId: "", description: "Support", quantity: 2, unitPrice: 50, discountPercent: 0, taxRateId: "" },
    { productId: "", description: "", quantity: 1, unitPrice: 0, discountPercent: 0, taxRateId: "" },
  ],
};
const form = (data: Partial<Initial> = {}) =>
  ScheduleForm({ products: [], taxRates: [], series: [], currencies: [], settings: null, initialData: { ...initialData, ...data } });
const hint = (data: Partial<Initial>) => all(form(data), (el) => el.type === "p")[0].props.children;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date("2027-02-10T12:00:00Z"), doNotFake: ["setTimeout"] });
});
afterEach(() => jest.useRealTimers());

it("shows the first dates from today on", () => {
  expect(hint({})).toBe("recurring.firstDates: 2/28/2027 · 3/31/2027 · 4/30/2027");
  expect(hint({ endDate: "2027-03-31" })).toBe("recurring.firstDates: 2/28/2027 · 3/31/2027");
});

it.each([
  ["the last date has passed", { endDate: "2027-02-09" }],
  ["the first date is empty", { startDate: "" }],
  ["the year is still being typed", { startDate: "0002-01-31" }],
])("says that there would be no invoice when %s", (_, data) => {
  expect(hint(data)).toBe("recurring.noDates");
});

it("locks the frequency and the first date once there is an invoice", () => {
  const locked = (datesFixed: boolean) => {
    const node = form({ datesFixed });
    const start = all(node, (el) => el.props.id === "schedule-start")[0].props.disabled;
    const end = all(node, (el) => el.props.id === "schedule-end")[0].props.disabled ?? false;
    return [start, end];
  };
  expect(locked(false)).toEqual([false, false]);
  expect(locked(true)).toEqual([true, false]);
  expect(hint({ datesFixed: true })).toBe("recurring.datesFixed");
});

it("sends the days as they were typed, without empty lines", async () => {
  jest.mocked(updateInvoiceSchedule).mockResolvedValue({ id: "s1" });
  buttons(form({ endDate: "2027-12-31" }))[0].props.onClick!();
  await settle();
  expect(updateInvoiceSchedule).toHaveBeenCalledWith("s1", {
    seriesId: null, currency: "USD", frequency: "MONTHLY", startDate: "2026-08-31", endDate: "2027-12-31",
    publicNotes: null, internalNotes: null,
    lineItems: [{ position: 0, productId: null, description: "Support", quantity: 2, unitPrice: 50, discountPercent: 0, taxRateId: null }],
  });
  expect(push).toHaveBeenCalledWith("/invoices/recurring/s1");
});

it.each([
  ["no account", { accountId: "" }, "form.accountRequired"],
  ["no line with a text", { lineItems: [] }, "form.lineItemRequired"],
  ["an end before the start", { endDate: "2026-08-30" }, "recurring.datesInvalid"],
])("sends nothing with %s", async (_, data, message) => {
  buttons(form(data))[0].props.onClick!();
  await settle();
  expect(toast.error).toHaveBeenCalledWith(message);
  expect(updateInvoiceSchedule).not.toHaveBeenCalled();
});

it.each([["DATES_FIXED", "recurring.datesFixed"], ["NO_DATES", "recurring.noDates"]])("stays on the form when the server answers %s", async (error, message) => {
  jest.mocked(updateInvoiceSchedule).mockResolvedValue({ error } as never);
  buttons(form())[0].props.onClick!();
  await settle();
  expect(toast.error).toHaveBeenCalledWith(message);
  expect(push).not.toHaveBeenCalled();
});

it("offers Pause or Resume, none once it has ended, and asks before it deletes", async () => {
  const confirm = jest.fn(() => false);
  (globalThis as { confirm?: unknown }).confirm = confirm;
  const actions = (paused: boolean, ended = false) => buttons(ScheduleActions({ scheduleId: "s1", paused, ended }));

  actions(false)[1].props.onClick!();
  await settle();
  expect(setInvoiceSchedulePaused).toHaveBeenLastCalledWith("s1", true);
  actions(true)[1].props.onClick!();
  await settle();
  expect(setInvoiceSchedulePaused).toHaveBeenLastCalledWith("s1", false);

  const ended = actions(false, true);
  expect(ended).toHaveLength(2);
  ended[1].props.onClick!();
  expect(deleteInvoiceSchedule).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  ended[1].props.onClick!();
  expect(deleteInvoiceSchedule).toHaveBeenCalledWith("s1");
});
