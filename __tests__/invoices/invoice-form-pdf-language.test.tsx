import type { ReactElement, ReactNode } from "react";

// No jsdom here: the form is called as a function with a stand-in for useState.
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
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/components/ui/account-search-combobox", () => ({ AccountSearchCombobox: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/line-items-editor", () => ({ LineItemsEditor: () => null }));
jest.mock("@/actions/invoices/create-invoice", () => ({ createInvoice: jest.fn(async () => ({ id: "i1" })) }));
jest.mock("@/actions/invoices/update-invoice", () => ({ updateInvoice: jest.fn(async () => ({ id: "i1" })) }));
jest.mock("@/actions/crm/accounts/get-account-by-id", () => ({ getAccountById: jest.fn() }));

import { toast } from "sonner";
import { getAccountById } from "@/actions/crm/accounts/get-account-by-id";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { InvoiceForm } from "@/app/[locale]/(routes)/invoices/components/invoice-form";
import { AccountSearchCombobox } from "@/components/ui/account-search-combobox";
import { Button } from "@/components/ui/button";

type Props = Record<string, any>;
type FormProps = Parameters<typeof InvoiceForm>[0];

const lineItems = [
  { productId: null, description: "Chair", quantity: "1", unitPrice: "10", discountPercent: "0", taxRateId: null,
    unitCode: null, vatCategory: null, exemptionReason: null, vatexCode: null },
];
const invoice: NonNullable<FormProps["initialData"]> = {
  id: "i1", type: "INVOICE", accountId: "czech", seriesId: null, currency: "EUR", dueDate: null, bankName: null,
  iban: null, swift: null, variableSymbol: null, publicNotes: null, internalNotes: null, pdfLanguage: null,
  accountCountry: "Česko", lineItems,
};

function all(node: ReactNode, match: (el: ReactElement<Props>) => boolean): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, match));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return [...(match(el) ? [el] : []), ...all(el.props.children, match)];
}

function open(initialData?: FormProps["initialData"]) {
  slots = [];
  const tree = () => {
    slot = 0;
    return InvoiceForm({ products: [], taxRates: [], series: [], currencies: [], settings: null, initialData });
  };
  const languageField = () => {
    const field = all(tree(), (el) => el.props.className === "space-y-2").find(
      (el) => all(el, (e) => e.props.htmlFor === "pdf-language").length,
    )!;
    return all(field, (el) => !!el.props.onValueChange)[0];
  };
  // Radix reports a pick of the shown language only while the field has no value, only a placeholder
  const language = () => {
    const field = languageField();
    return (field.props.value || all(field, (el) => !!el.props.placeholder)[0].props.placeholder).replace("pdfLanguages.", "");
  };
  return {
    language,
    canPick: (code: string) => languageField().props.value !== code,
    pickLanguage: (code: string) => languageField().props.onValueChange(code),
    pickCustomer: (id: string) => all(tree(), (el) => el.type === AccountSearchCombobox)[0].props.onChange(id),
    save: () => all(tree(), (el) => el.type === Button)[0].props.onClick(),
  };
}

beforeEach(() => {
  (globalThis as { React?: unknown }).React = jest.requireActual("react");
  const countries: Record<string, string | null> = { czech: "Česká republika", german: "Germany", unknown: null };
  jest.mocked(getAccountById).mockImplementation(async (id) => ({ id, name: id, billing_country: countries[id] }));
});

it("preselects the language from the customer's country, until the user picks one", async () => {
  const form = open();
  expect(form.language()).toBe("en");
  await form.pickCustomer("czech");
  expect(form.language()).toBe("cz");
  await form.pickCustomer("german");
  expect(form.language()).toBe("en");
  await form.pickCustomer("czech");
  await form.pickCustomer("unknown");
  expect(form.language()).toBe("en");

  form.pickLanguage("cz");
  await form.pickCustomer("german");
  expect(form.language()).toBe("cz");
});

it("opens a saved draft with its language, and one without a choice follows the customer", async () => {
  expect(open({ ...invoice, pdfLanguage: "en" }).language()).toBe("en");

  const form = open(invoice);
  expect(form.language()).toBe("cz");
  await form.pickCustomer("german");
  expect(form.language()).toBe("en");
});

it("ignores the country of a customer that is no longer selected", async () => {
  const form = open();
  let answer = (_: Awaited<ReturnType<typeof getAccountById>>) => {};
  jest.mocked(getAccountById).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const slow = form.pickCustomer("german");
  await form.pickCustomer("czech");
  answer({ id: "german", name: "german", billing_country: "Germany" });
  await slow;
  expect(form.language()).toBe("cz");
});

it("counts picking the preselected language as a choice", async () => {
  const form = open(invoice);
  expect(form.language()).toBe("cz");
  expect(form.canPick("cz")).toBe(true);
  form.pickLanguage("cz");
  await form.pickCustomer("german");
  expect(form.language()).toBe("cz");
});

it("shows English when the customer's country cannot be read", async () => {
  const form = open(invoice);
  jest.mocked(getAccountById).mockRejectedValueOnce(new Error("offline"));
  await expect(form.pickCustomer("german")).resolves.toBeUndefined();
  expect(form.language()).toBe("en");
});

it("says so when the invoice is no longer a draft", async () => {
  jest.mocked(updateInvoice).mockResolvedValueOnce({ error: "NOT_DRAFT" } as never);
  await open(invoice).save();
  expect(toast.error).toHaveBeenCalledWith("notDraft");
  expect(toast.success).not.toHaveBeenCalled();
});

it("saves only a language the user picked", async () => {
  const form = open(invoice);
  await form.save();
  expect(updateInvoice).toHaveBeenLastCalledWith("i1", expect.objectContaining({ pdfLanguage: null }));
  form.pickLanguage("en");
  await form.save();
  expect(updateInvoice).toHaveBeenLastCalledWith("i1", expect.objectContaining({ pdfLanguage: "en" }));
});

it("takes the bank details of the settings only as a set, for an invoice without an IBAN", () => {
  const settings = { bankName: "Our bank", iban: "CZ11", swift: "OURSWIFT" } as FormProps["settings"];
  const bankDetails = (initialData: FormProps["initialData"]) => {
    slots = [];
    slot = 0;
    const form = InvoiceForm({ products: [], taxRates: [], series: [], currencies: [], settings, initialData });
    const values = all(form, (el) => typeof el.props.value === "string").map((el) => el.props.value);
    return ["Our bank", "CZ11", "OURSWIFT", "SK22"].filter((value) => values.includes(value));
  };
  expect(bankDetails(undefined)).toEqual(["Our bank", "CZ11", "OURSWIFT"]);
  expect(bankDetails(invoice)).toEqual(["Our bank", "CZ11", "OURSWIFT"]);
  expect(bankDetails({ ...invoice, iban: "SK22" })).toEqual(["SK22"]);
});
