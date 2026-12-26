/** What the lines of an invoice take from the product and the tax rate, and what the page of the invoice shows of it. */
jest.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
jest.mock("next-intl/server", () => ({ getLocale: async () => "en", getTranslations: async () => (key: string) => key }));
jest.mock("next/navigation", () => ({ notFound: jest.fn() }));
jest.mock("@/lib/authz", () => ({ requireAuthenticated: jest.fn(async () => ({ id: "u1", role: "admin" })) }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-invoices", () => ({ getInvoiceById: jest.fn(), areRemindersOn: jest.fn(async () => false) }));
jest.mock("@/lib/plugins/slots", () => ({ getInvoicePanels: jest.fn(async () => []) }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-schedules", () => ({ getScheduleFrequency: jest.fn() }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/invoice-actions", () => ({ InvoiceActions: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/payment-list", () => ({ PaymentList: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/[invoiceId]/components/activity-log", () => ({ ActivityLog: () => null }));

import React, { type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import InvoiceDetailPage from "@/app/[locale]/(routes)/invoices/[invoiceId]/page";
import { LineItemsEditor, type LineItemRow } from "@/app/[locale]/(routes)/invoices/components/line-items-editor";
import { VatTreatmentFields } from "@/app/[locale]/(routes)/invoices/components/vat-treatment";
import { getInvoiceById } from "@/app/[locale]/(routes)/invoices/data/get-invoices";
import { Select } from "@/components/ui/select";
import { einvoiceInputs } from "@/lib/invoices/einvoice";

(global as { React?: typeof React }).React = React;

type Props = { children?: ReactNode; value?: string; onValueChange?: (value: string) => void };
function all(node: ReactNode, type: unknown): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((child) => all(child, type));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Props>;
  return [...(el.type === type ? [el] : []), ...all(el.props.children, type)];
}

const EXEMPT = { vatCategory: "E", exemptionReason: "Insurance", vatexCode: "VATEX-EU-135-1" };
const NONE = { vatCategory: null, exemptionReason: null, vatexCode: null };
const products = [
  { id: "consulting", name: "Consulting", unit_code: "HUR" },
  { id: "cable", name: "Cable", unit_code: "MTR" },
  { id: "other", name: "Other", unit_code: null },
];
const taxRates = [
  { id: "exempt", name: "Exempt", rate: "0", ...EXEMPT },
  { id: "plain", name: "Plain", rate: "0", ...NONE },
];

function editor(item: Partial<LineItemRow>) {
  const onChange = jest.fn();
  const row: LineItemRow = {
    productId: "", description: "", quantity: 1, unitPrice: 0, discountPercent: 0, taxRateId: "", ...einvoiceInputs(), ...item,
  };
  const tree = LineItemsEditor({ items: [row], onChange, products, taxRates });
  const vat = all(tree, VatTreatmentFields)[0] as unknown as ReactElement<Parameters<typeof VatTreatmentFields>[0]>;
  return {
    pickProduct: (id: string) => {
      all(tree, Select)[0].props.onValueChange!(id);
      return onChange.mock.lastCall[0][0] as LineItemRow;
    },
    pickTaxRate: (id: string) => {
      all(tree, Select)[1].props.onValueChange!(id);
      return onChange.mock.lastCall[0][0] as LineItemRow;
    },
    pickCategory: (category: string) => {
      all(VatTreatmentFields(vat.props), Select)[0].props.onValueChange!(category);
      return onChange.mock.lastCall[0][0] as LineItemRow;
    },
    emptyLabel: vat.props.emptyLabel,
  };
}

describe("picking a tax rate", () => {
  const OWN = { vatCategory: "AE", exemptionReason: "Reverse charge", vatexCode: "" };

  it("drops the VAT treatment that is the one of the tax rate before", () => {
    expect(editor({ taxRateId: "exempt", ...EXEMPT }).pickTaxRate("plain")).toMatchObject({
      taxRateId: "plain", vatCategory: "", exemptionReason: "", vatexCode: "",
    });
  });

  it.each([
    ["another category", OWN],
    ["another reason", { ...EXEMPT, exemptionReason: "Education" }],
  ])("keeps %s the user chose", (_name, own) => {
    expect(editor({ taxRateId: "exempt", ...own }).pickTaxRate("plain")).toMatchObject({ taxRateId: "plain", ...own });
  });
});

describe("picking a product", () => {
  it.each([
    ["fills in its unit", { unitCode: "" }, "consulting", "HUR"],
    ["keeps the unit the user chose", { unitCode: "DAY" }, "consulting", "DAY"],
    ["keeps the unit the user chose instead of the one of the product before", { productId: "cable", unitCode: "DAY" }, "consulting", "DAY"],
    ["replaces the unit that came with the product before", { productId: "cable", unitCode: "MTR" }, "consulting", "HUR"],
    ["takes that unit away when the new product has none", { productId: "cable", unitCode: "MTR" }, "other", ""],
    ["keeps the unit of a product that is no longer offered", { productId: "archived", unitCode: "KGM" }, "consulting", "KGM"],
  ])("%s", (_name, item, product, unitCode) => {
    expect(editor(item).pickProduct(product)).toMatchObject({ productId: product, unitCode });
  });
});

describe("the VAT category", () => {
  it("is the one of the tax rate until the user picks one", () => {
    expect(editor({ taxRateId: "exempt" }).emptyLabel).toBe("fromTaxRate: vatCategories.E (E)");
    expect(editor({ taxRateId: "plain" }).emptyLabel).toBe("fromTaxRate");
    expect(editor({ taxRateId: "switched-off" }).emptyLabel).toBe("fromTaxRate");
    expect(editor({}).emptyLabel).toBe("noCategory");
  });

  it("brings the reason of the tax rate only with the category of the tax rate", () => {
    expect(editor({ taxRateId: "exempt" }).pickCategory("E")).toMatchObject(EXEMPT);
    const before = { taxRateId: "exempt", ...EXEMPT };
    expect(editor(before).pickCategory("AE")).toMatchObject({ vatCategory: "AE", exemptionReason: "", vatexCode: "" });
    expect(editor(before).pickCategory("none")).toMatchObject({ vatCategory: "", exemptionReason: "", vatexCode: "" });
  });
});

it("shows what a draft takes from its tax rate, but on an issued invoice only what was issued", async () => {
  const pageOf = async (status: string, own: object = NONE) => {
    const line = {
      id: "l1", description: "Policy", product: null, quantity: 1, unitPrice: 1, discountPercent: 0, lineTotal: 1,
      unitCode: "HUR", taxRate: taxRates[0], ...own,
    };
    jest.mocked(getInvoiceById).mockResolvedValue({
      id: "i1", number: "1", type: "INVOICE", status, currency: "EUR", pdfLanguage: null, billingSnapshot: null,
      account: { name: "Customer" }, lineItems: [line], payments: [], activity: [], creditNotes: [],
      subtotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0, paidTotal: 0, balanceDue: 0,
    } as never);
    return renderToStaticMarkup(await InvoiceDetailPage({ params: Promise.resolve({ invoiceId: "i1" }) }));
  };
  expect(await pageOf("DRAFT")).toContain("vatCategories.E (E) · Insurance · VATEX-EU-135-1");
  expect(await pageOf("DRAFT")).toContain("units.HUR");
  expect(await pageOf("ISSUED")).not.toContain("vatCategories");
  expect(await pageOf("ISSUED", { ...NONE, vatCategory: "S" })).toContain("vatCategories.S (S)");
});
