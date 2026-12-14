jest.mock("next/navigation", () => ({ useRouter: () => ({}), notFound: jest.fn(), redirect: jest.fn() }));
jest.mock("next-intl/server", () => ({ getTranslations: jest.fn() }));
jest.mock("@/actions/crm/price-lists/price-lists", () => ({}));
jest.mock("@/app/[locale]/(routes)/admin/orders/_actions/orders", () => ({}));
jest.mock("@/app/[locale]/(routes)/crm/price-lists/components/RuleSheet", () => ({ RuleSheet: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/components/invoice-form", () => ({ InvoiceForm: () => null }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-invoices", () => ({ getInvoiceById: jest.fn() }));
jest.mock("@/components/ui/select", () => {
  const None = () => null;
  return { Select: None, SelectContent: None, SelectItem: None, SelectTrigger: None, SelectValue: None };
});
jest.mock("@/lib/authz", () => ({ requireAuthenticated: async () => ({ id: "u1" }) }));
jest.mock("@/lib/prisma", () => {
  const many = { findMany: async () => [] };
  return { prismadb: { crm_Products: many, invoice_TaxRates: many, invoice_Series: many, currency: many, invoice_Settings: { findFirst: async () => null } } };
});

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { getTranslations } from "next-intl/server";
import { OrderSettingsForm } from "@/app/[locale]/(routes)/admin/orders/_components/OrderSettingsForm";
import { OrderView } from "@/app/[locale]/(routes)/crm/orders/components/OrderView";
import { PriceCheckPanel } from "@/app/[locale]/(routes)/crm/price-lists/components/PriceCheckPanel";
import { RulesTable } from "@/app/[locale]/(routes)/crm/price-lists/components/RulesTable";
import EditInvoicePage from "@/app/[locale]/(routes)/invoices/[invoiceId]/edit/page";
import { getInvoiceById } from "@/app/[locale]/(routes)/invoices/data/get-invoices";
import ar from "@/locales/ar.json";

// Jest compiles JSX in classic mode, so the component files need React in scope.
(global as unknown as { React: typeof React }).React = React;

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<NextIntlClientProvider locale="ar" timeZone="UTC" messages={ar as never}>{node}</NextIntlClientProvider>);
const expectIsolated = (html: string, ...values: string[]) => values.forEach((v) => expect(html).toContain(`<bdi>${v}</bdi>`));

// After Arabic text a browser paints 2026-01-15 as 15-01-2026 and −15 % as 15 %−.
describe("order, price list and invoice screens keep dates and numbers whole in Arabic", () => {
  it("OrderView: delivery address, requested date, note and discount", () => {
    const line = { id: "l1", productName: "Tube", sku: null, quantity: "2", unit: null, listPrice: "100.00", unitPrice: "85.00", belowList: true, discountPercent: "15", vatRate: "21", lineTotal: "170.00" };
    const order = { source: "CRM", priceListName: null, shipping_street: "12-14 King Road", shipping_postal_code: "110 00", requestedDeliveryDate: "2026-01-15", note: "+966 11 234 50", lines: [line], belowListTotal: "0.00", currency: "EUR" };
    expectIsolated(render(<OrderView order={order as never} />), "12-14 King Road", "110 00", "2026-01-15", "+966 11 234 50", "−15 %");
  });

  it("RulesTable: discount and surcharge of a formula", () => {
    const rule = { id: "r1", appliesTo: "ALL", minQuantity: 1, createdAt: "2026-01-01", dateStart: null, dateEnd: null, computePrice: "FORMULA", base: "LIST_PRICE", priceDiscount: 15, priceSurcharge: 7, priceRound: 0 };
    expectIsolated(render(<RulesTable list={{ id: "p1", rules: [rule] } as never} canWrite={false} products={[]} categories={[]} lists={[]} />), "−15 %", "+7");
  });

  it("PriceCheckPanel: value of each step", () => {
    const result = { price: "85.00", listPrice: "100.00", currency: "EUR", ruleId: "r1", steps: [{ label: "discount", value: "-15 %" }] };
    const useState = React.useState;
    // The result appears after a click; a static render starts with it instead.
    const spy = jest.spyOn(React, "useState").mockImplementation(((initial: unknown) => useState(initial === null ? result : initial)) as never);
    const html = render(<PriceCheckPanel priceListId="p1" products={[]} />);
    spy.mockRestore();
    expectIsolated(html, "-15 %");
  });

  it("OrderSettingsForm: preview of the next number", () => {
    const initial = { name: "Orders", template: "", resetPolicy: "YEARLY", active: true, emails: false, preview: "2026-0007" } as const;
    expectIsolated(render(<OrderSettingsForm initial={initial} />), "2026-0007");
  });

  it("invoice edit title: invoice number", async () => {
    jest.mocked(getTranslations).mockResolvedValue(createTranslator({ locale: "ar", messages: ar as never, namespace: "InvoicesPage" as never }) as never);
    jest.mocked(getInvoiceById).mockResolvedValue({ id: "i1", status: "DRAFT", number: "2026-0012", account: { billing_country: null }, lineItems: [] } as never);
    const page = await EditInvoicePage({ params: Promise.resolve({ invoiceId: "i1" }) });
    expectIsolated(render((page.props as { title: React.ReactNode }).title), "2026-0012");
  });
});
