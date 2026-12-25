import type { ReactElement, ReactNode } from "react";

// Date fields that start filled in must start on the app's day, not the UTC day.
// No jsdom here: the components are called as functions with a stand-in for useState.
let slots: unknown[] = [];
let slot = 0;
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const i = slot++;
    if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
    return [slots[i], (next: unknown) => void (slots[i] = typeof next === "function" ? next(slots[i]) : next)];
  },
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), refresh: jest.fn() }) }));
jest.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/actions/invoices/add-payment", () => ({ addPayment: jest.fn() }));
jest.mock("@/components/ui/account-search-combobox", () => ({ AccountSearchCombobox: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/line-items-editor", () => ({ LineItemsEditor: () => null }));
jest.mock("@/actions/invoices/get-creditable-invoices", () => ({ getCreditableInvoices: jest.fn() }));
jest.mock("@/actions/invoices/create-invoice", () => ({ createInvoice: jest.fn() }));
jest.mock("@/actions/invoices/update-invoice", () => ({ updateInvoice: jest.fn() }));
jest.mock("@/actions/crm/accounts/get-account-by-id", () => ({ getAccountById: jest.fn() }));

import { AddPaymentDialog } from "@/app/[locale]/(routes)/invoices/[invoiceId]/components/add-payment-dialog";
import { InvoiceForm } from "@/app/[locale]/(routes)/invoices/components/invoice-form";

type Props = Record<string, any>;

function all(node: ReactNode, match: (el: ReactElement<Props>) => boolean): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, match));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return [...(match(el) ? [el] : []), ...all(el.props.children, match)];
}

const dateInput = (tree: ReactNode) => all(tree, (el) => el.props.type === "date")[0].props.value;

beforeEach(() => {
  (globalThis as { React?: unknown }).React = jest.requireActual("react");
  slots = [];
  slot = 0;
  // 23:30 UTC on 1 March is 00:30 on 2 March in Prague
  jest.useFakeTimers({ now: new Date("2026-03-01T23:30:00Z") });
});

afterEach(() => jest.useRealTimers());

it("a new payment starts on today's date in the app's time zone", () => {
  expect(dateInput(AddPaymentDialog({ invoiceId: "i1", balanceDue: "100", currency: "CZK" }))).toBe("2026-03-02");
});

it("a new invoice's due date counts the default days from today in the app's time zone", () => {
  const tree = InvoiceForm({
    products: [], taxRates: [], series: [], currencies: [], settings: { defaultDueDays: 14 } as never,
  });
  expect(dateInput(tree)).toBe("2026-03-16");
});
