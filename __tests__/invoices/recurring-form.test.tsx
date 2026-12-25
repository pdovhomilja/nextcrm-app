/** The form for a recurring invoice: what it says about the dates, what it sends, and what it does with a refusal. */
const push = jest.fn();
// No jsdom here: the component is called as a function, so useState only has to keep its values between two calls.
const mockStates: unknown[] = [];
let mockCall = 0;
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const n = mockCall++;
    if (!(n in mockStates)) mockStates[n] = typeof initial === "function" ? initial() : initial;
    return [mockStates[n], (value: unknown) => { mockStates[n] = value; }];
  },
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: jest.fn(), back: jest.fn() }) }));
jest.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: object) => (values ? `${key}: ${Object.values(values).join(", ")}` : key),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/components/ui/account-search-combobox", () => ({ AccountSearchCombobox: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/line-items-editor", () => ({ LineItemsEditor: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/totals-panel", () => ({ TotalsPanel: () => null }));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
jest.mock("@/app/[locale]/(routes)/components/ui/Container", () => ({ __esModule: true, default: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-schedules", () => ({
  getScheduleById: jest.fn(),
  getScheduleFormOptions: async () => ({}),
  hasScheduledInvoice: async () => true,
}));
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
import { getScheduleById } from "@/app/[locale]/(routes)/invoices/data/get-schedules";
import EditRecurringInvoicePage from "@/app/[locale]/(routes)/invoices/recurring/[scheduleId]/edit/page";
import { ScheduleActions } from "@/app/[locale]/(routes)/invoices/recurring/components/schedule-actions";
import { ScheduleForm } from "@/app/[locale]/(routes)/invoices/recurring/components/schedule-form";

(global as { React?: typeof React }).React = React;

type Element = ReactElement<{ children?: ReactNode; onClick?: () => unknown; onChange?: () => void; checked?: boolean; id?: string; disabled?: boolean }>;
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
  id: "s1", datesFixed: false, nextDate: "2027-02-28", accountId: "a1", seriesId: null, currency: "USD", frequency: "MONTHLY",
  startDate: "2026-08-31", endDate: "", publicNotes: "", internalNotes: "",
  lineItems: [
    { productId: "", description: "Support", quantity: 2, unitPrice: 50, discountPercent: 0, taxRateId: "",
      unitCode: "HUR", vatCategory: "O", exemptionReason: "Outside the scope", vatexCode: "" },
    { productId: "", description: "", quantity: 1, unitPrice: 0, discountPercent: 0, taxRateId: "",
      unitCode: "", vatCategory: "", exemptionReason: "", vatexCode: "" },
  ],
};
/** The form as it is now, after what was clicked in it. */
const again = (data: Partial<Initial> = {}) => {
  mockCall = 0;
  return ScheduleForm({ products: [], taxRates: [], series: [], currencies: [], settings: null, initialData: { ...initialData, ...data } });
};
const form = (data: Partial<Initial> = {}) => {
  mockStates.length = 0;
  return again(data);
};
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

describe("missed dates", () => {
  // Today is 10 February 2027. The last days of November, December and January have no invoice
  const missed = { nextDate: "2026-11-30" };
  const plain = (node: ReactNode): string =>
    Array.isArray(node) ? node.map(plain).join("") : typeof node === "string" ? node : plain((node as Element).props.children);
  const texts = (node: ReactNode) =>
    all(node, (el) => el.type === "fieldset").flatMap((box) => all(box, (el) => el.type === "p" || el.type === "span").map((el) => plain(el.props.children)));
  const radios = (node: ReactNode) => all(node, (el) => el.type === "input");
  const skip = (data: Partial<Initial>) => {
    radios(form(data))[1].props.onChange!();
    return again(data);
  };

  it("says how many and from when, and creates them unless the user decides otherwise", () => {
    expect(texts(form(missed))).toEqual(["recurring.missed.count: 3, 11/30/2026", "recurring.missed.create", "recurring.missed.skip: 2/28/2027"]);
    expect(radios(form(missed)).map((el) => el.props.checked)).toEqual([true, false]);
    expect(radios(skip(missed)).map((el) => el.props.checked)).toEqual([false, true]);
  });

  it("the first dates follow the choice", () => {
    expect(hint(missed)).toBe("recurring.firstDates: 11/30/2026 · 12/31/2026 · 1/31/2027");
    expect(all(skip(missed), (el) => el.type === "p")[0].props.children).toBe("recurring.firstDates: 2/28/2027 · 3/31/2027 · 4/30/2027");
  });

  it("sends the choice", async () => {
    jest.mocked(updateInvoiceSchedule).mockResolvedValue({ id: "s1" });
    buttons(skip(missed))[0].props.onClick!();
    await settle();
    expect(updateInvoiceSchedule).toHaveBeenCalledWith("s1", expect.objectContaining({ skipMissed: true }));
  });

  it("sends the day it was showing, by the day in Prague, also when it is saved after midnight", async () => {
    jest.mocked(updateInvoiceSchedule).mockResolvedValue({ id: "s1" });
    jest.setSystemTime(new Date("2027-02-27T23:30:00Z")); // 28 February, 00:30 in Prague
    const open = skip(missed);
    expect(texts(open)[2]).toBe("recurring.missed.skip: 2/28/2027");
    jest.setSystemTime(new Date("2027-02-28T23:10:00Z")); // 1 March, 00:10
    buttons(open)[0].props.onClick!();
    await settle();
    expect(updateInvoiceSchedule).toHaveBeenLastCalledWith("s1", expect.objectContaining({ skipMissed: true, formDay: "2027-02-28" }));

    // Once something is typed, the page shows the next day, and sends that
    const later = again(missed);
    expect(texts(later)[2]).toBe("recurring.missed.skip: 3/31/2027");
    buttons(later)[0].props.onClick!();
    await settle();
    expect(updateInvoiceSchedule).toHaveBeenLastCalledWith("s1", expect.objectContaining({ skipMissed: true, formDay: "2027-03-01" }));
  });

  it("counts up to the last date, and says that skipping ends it once that has passed", () => {
    expect(texts(form({ ...missed, endDate: "2026-12-31" }))).toEqual([
      "recurring.missed.count: 2, 11/30/2026", "recurring.missed.create", "recurring.missed.skipAndEnd",
    ]);
  });

  it.each([
    ["the next date is today", { nextDate: "2027-02-10", frequency: "WEEKLY", startDate: "2027-02-03" }],
    ["the next date is still to come", {}],
    ["it is paused or has ended", { nextDate: null }],
  ] as [string, Partial<Initial>][])("asks nothing when %s", (_, data) => {
    expect(texts(form(data))).toEqual([]);
  });

  it("asks nothing once the rhythm is changed: it then starts from today", () => {
    const start = all(form(missed), (el) => el.props.id === "schedule-start")[0];
    (start.props.onChange as unknown as (event: object) => void)({ target: { value: "2026-08-30" } });
    expect(texts(again(missed))).toEqual([]);
  });

  it.each([
    ["the date it waits at", { paused: false, nextRunDate: new Date("2026-11-30") }, "2026-11-30"],
    ["nothing for a paused one, which skips them anyway", { paused: true, nextRunDate: new Date("2026-11-30") }, null],
    ["nothing for one that has ended", { paused: false, nextRunDate: null }, null],
  ])("the page passes %s", async (_, data, nextDate) => {
    jest.mocked(getScheduleById).mockResolvedValue({ startDate: new Date("2026-08-31"), endDate: null, lineItems: [], ...data } as never);
    const page = await EditRecurringInvoicePage({ params: Promise.resolve({ scheduleId: "s1" }) });
    const [node] = all(page, (el) => el.type === ScheduleForm);
    expect((node.props as unknown as { initialData: Initial }).initialData.nextDate).toBe(nextDate);
  });
});

it("sends the days as they were typed, without empty lines", async () => {
  jest.mocked(updateInvoiceSchedule).mockResolvedValue({ id: "s1" });
  buttons(form({ endDate: "2027-12-31" }))[0].props.onClick!();
  await settle();
  expect(updateInvoiceSchedule).toHaveBeenCalledWith("s1", {
    seriesId: null, currency: "USD", frequency: "MONTHLY", startDate: "2026-08-31", endDate: "2027-12-31",
    publicNotes: null, internalNotes: null, skipMissed: false, formDay: "2027-02-10",
    lineItems: [{ position: 0, productId: null, description: "Support", quantity: 2, unitPrice: 50, discountPercent: 0, taxRateId: null,
      unitCode: "HUR", vatCategory: "O", exemptionReason: "Outside the scope", vatexCode: null }],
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
