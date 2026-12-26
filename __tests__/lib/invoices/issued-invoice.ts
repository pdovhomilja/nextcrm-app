/** Issued invoices for the tests of the electronic invoice formats. */
import { Decimal } from "decimal.js";
import { computeInvoiceTotals, computeLineTotal } from "@/lib/invoices/totals";
import type { UblInvoice, UblSettings } from "@/lib/invoices/ubl";

export const SETTINGS: UblSettings = {
  companyName: "Dodavatel s.r.o.", companyAddress: "Dlouhá 1", companyCity: "Praha", companyZip: "110 00",
  companyCountry: "Česká republika", companyVatId: "CZ12345678", companyTaxId: null, companyRegNo: "12345678",
  iban: "CZ65 0800 0000 1920 0014 5399", swift: "GIBACZPX",
};

const EMPTY = { vatCategory: null, exemptionReason: null, vatexCode: null };
export const S21 = { rate: 21, vatCategory: "S" };
export const EXEMPT = { rate: 0, vatCategory: "E", exemptionReason: "Insurance, Art. 135", vatexCode: "VATEX-EU-135-1" };

export type LineFields = {
  description?: string; quantity?: number | string; unitPrice?: number | string; discountPercent?: number | string;
  rate?: number | null; unitCode?: string | null; vatCategory?: string | null; exemptionReason?: string | null; vatexCode?: string | null;
};

/** An invoice as issuing stores it: amounts from lib/invoices/totals.ts. */
export function invoice(lines: LineFields[], fields: Partial<UblInvoice> & { paid?: string } = {}): UblInvoice {
  const { paid = "0", ...rest } = fields;
  const inputs = lines.map((l) => ({
    quantity: new Decimal(l.quantity ?? 1),
    unitPrice: new Decimal(l.unitPrice ?? 100),
    discountPercent: new Decimal(l.discountPercent ?? 0),
    taxRate: new Decimal(l.rate ?? 0),
  }));
  const totals = computeInvoiceTotals(inputs);
  return {
    type: "INVOICE",
    number: "2026-0001",
    issueDate: new Date("2026-12-01T00:00:00Z"),
    taxableSupplyDate: new Date("2026-11-30T00:00:00Z"),
    dueDate: new Date("2026-12-15T00:00:00Z"),
    currency: "CZK",
    subtotal: totals.subtotal,
    vatTotal: totals.vatTotal,
    grandTotal: totals.grandTotal,
    paidTotal: paid,
    balanceDue: totals.grandTotal.sub(paid),
    billingSnapshot: {
      name: "Odběratel a.s.", street: "Hlavná 2", city: "Bratislava", zip: "811 01", state: null, country: "Slovensko",
      vat_id: "SK2020202020", registration_id: "87654321",
    },
    iban: null,
    swift: null,
    variableSymbol: "20260001",
    publicNotes: null,
    originalInvoice: null,
    lineItems: lines.map((l, i) => {
      const { lineSubtotal, lineVat } = computeLineTotal(inputs[i]);
      return {
        description: l.description ?? "Consulting",
        ...inputs[i],
        taxRateSnapshot: l.rate === null ? null : inputs[i].taxRate,
        unitCode: l.unitCode === undefined ? "HUR" : l.unitCode,
        ...EMPTY,
        vatCategory: l.vatCategory ?? null,
        exemptionReason: l.exemptionReason ?? null,
        vatexCode: l.vatexCode ?? null,
        lineSubtotal,
        lineVat,
      };
    }),
    ...rest,
  };
}
