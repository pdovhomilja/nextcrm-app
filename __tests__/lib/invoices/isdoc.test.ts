/**
 * The ISDOC 6.0.2 file of an issued invoice. The official schema and Schematron are not in the repo: `checked` holds
 * our own version of the rules on amounts that every file must meet (chapters A.10 and A.11 of the standard).
 */
import { Decimal } from "decimal.js";
import { convert } from "xmlbuilder2";
import { eInvoiceFileName } from "@/lib/invoices/einvoice-files";
import { buildInvoiceIsdoc, type IsdocInvoice } from "@/lib/invoices/isdoc";
import type { UblSettings } from "@/lib/invoices/ubl";
import { EXEMPT, invoice, S21, SETTINGS, type LineFields } from "./issued-invoice";

const ID = "3f2b8c1e-5d47-4a90-9b1c-7e6f5a4d3c2b";
const CZ_BUYER = { name: "Odběratel a.s.", street: "Krátká 2", city: "Brno", zip: "602 00", country: "CZ", vat_id: "CZ87654321", registration_id: "87654321" };
const ORIGINAL = { type: "INVOICE", number: "2026-0009", issueDate: new Date("2026-11-02T00:00:00Z") };

const issued = (lines: LineFields[], fields: Parameters<typeof invoice>[1] & Partial<IsdocInvoice> = {}): IsdocInvoice => ({
  id: ID, baseCurrency: "CZK", fxRateToBase: "1", ...invoice(lines, fields),
});

type Xml = string & { [name: string]: Xml };
const list = (node: Xml | undefined): Xml[] => (node === undefined ? [] : Array.isArray(node) ? node : [node]);

/** The file as an object, after the checks that hold for every file. */
function checked(inv: IsdocInvoice, settings: UblSettings = SETTINGS) {
  const result = buildInvoiceIsdoc(inv, settings);
  if ("problems" in result) throw new Error(JSON.stringify(result.problems));
  const doc = (convert(result.xml, { format: "object" }) as { Invoice: Xml }).Invoice;
  const rates = list(doc.TaxTotal.TaxSubTotal);
  const total = doc.LegalMonetaryTotal;
  expect(/<\w+Curr>/.test(result.xml)).toBe(inv.currency !== inv.baseCurrency); // chapters 4.1.2 and 4.1.3
  for (const curr of inv.currency === inv.baseCurrency ? [""] : ["", "Curr"]) {
    const sum = (name: string) => rates.reduce((all, rate) => all.add(rate[name + curr]), new Decimal(0)).toFixed(2);
    for (const rate of rates) {
      expect(new Decimal(rate[`TaxableAmount${curr}`]).add(rate[`TaxAmount${curr}`]).toFixed(2)).toBe(rate[`TaxInclusiveAmount${curr}`]);
    }
    expect(doc.TaxTotal[`TaxAmount${curr}`]).toBe(sum("TaxAmount"));
    expect(total[`TaxExclusiveAmount${curr}`]).toBe(sum("TaxableAmount"));
    expect(total[`TaxInclusiveAmount${curr}`]).toBe(sum("TaxInclusiveAmount"));
    expect(total[`PayableAmount${curr}`]).toBe(sum("DifferenceTaxInclusiveAmount"));
  }
  return doc;
}
const problems = (inv: IsdocInvoice, settings: UblSettings | null = SETTINGS) => {
  const result = buildInvoiceIsdoc(inv, settings);
  return "problems" in result ? result.problems : [];
};

it("has the document, the parties and the payment", () => {
  // convert() leaves the entities as they are in the file
  const doc = checked(issued([S21], { billingSnapshot: CZ_BUYER, publicNotes: "Díky & <ahoj>" }));
  expect(doc).toMatchObject({
    DocumentType: "1", ID: "2026-0001", UUID: ID, IssueDate: "2026-12-01", TaxPointDate: "2026-11-30", VATApplicable: "true",
    Note: "Díky &amp; &lt;ahoj&gt;", LocalCurrencyCode: "CZK", CurrRate: "1", RefCurrRate: "1",
  });
  expect(doc.AccountingSupplierParty.Party).toMatchObject({
    PartyIdentification: { ID: "12345678" },
    PostalAddress: { StreetName: "Dlouhá 1", CityName: "Praha", PostalZone: "110 00", Country: { IdentificationCode: "CZ", Name: "Česko" } },
    PartyTaxScheme: { CompanyID: "CZ12345678", TaxScheme: "VAT" },
  });
  expect(doc.AccountingCustomerParty.Party.PartyName.Name).toBe("Odběratel a.s.");
  expect(doc.PaymentMeans.Payment).toMatchObject({
    PaidAmount: "121.00",
    PaymentMeansCode: "42",
    Details: {
      PaymentDueDate: "2026-12-15", ID: "19-2000145399", BankCode: "0800",
      IBAN: "CZ6508000000192000145399", BIC: "GIBACZPX", VariableSymbol: "20260001",
    },
  });
});

it("has each line as it was issued, and one total for each rate", () => {
  const doc = checked(issued([{ ...S21, quantity: 3, unitPrice: "33.33", discountPercent: 10 }, S21, { ...S21, rate: 12 }]));
  const [first] = list(doc.InvoiceLines.InvoiceLine);
  expect(first).toMatchObject({
    InvoicedQuantity: { "@unitCode": "HUR", "#": "3" },
    LineExtensionAmount: "89.99", LineExtensionAmountBeforeDiscount: "99.99", LineExtensionTaxAmount: "18.90",
    LineExtensionAmountTaxInclusive: "108.89", UnitPrice: "29.997",
    ClassifiedTaxCategory: { Percent: "21", VATCalculationMethod: "0", VATApplicable: "true" },
    Item: { Description: "Consulting" },
  });
  expect(list(doc.TaxTotal.TaxSubTotal).map((rate) => [rate.TaxCategory.Percent, rate.TaxableAmount, rate.TaxAmount])).toEqual([
    ["21", "189.99", "39.90"],
    ["12", "100.00", "12.00"],
  ]);
});

it("has every amount in both currencies when the invoice is in a foreign one", () => {
  const doc = checked(issued([{ ...S21, unitPrice: "10.01" }, { ...S21, rate: 12, unitPrice: "3.33" }], { currency: "EUR", fxRateToBase: "24.335" }));
  expect(doc).toMatchObject({ LocalCurrencyCode: "CZK", ForeignCurrencyCode: "EUR", CurrRate: "24.335" });
  expect(list(doc.InvoiceLines.InvoiceLine)[0]).toMatchObject({
    LineExtensionAmountCurr: "10.01", LineExtensionAmount: "243.59", LineExtensionTaxAmount: "51.10", UnitPrice: "243.59335",
  });
  expect(doc.LegalMonetaryTotal).toMatchObject({ PayableAmountCurr: "15.84", PayableAmount: "385.46" });
  expect(doc.PaymentMeans.Payment.PaidAmount).toBe("385.46"); // it has no foreign twin, so it is in the domestic currency
});

it("has a credit note in positive amounts, with the invoice it corrects and no payment", () => {
  const doc = checked(issued([S21], { type: "CREDIT_NOTE", originalInvoice: ORIGINAL }));
  expect(doc.DocumentType).toBe("2");
  expect(doc.OriginalDocumentReferences.OriginalDocumentReference).toEqual({ ID: "2026-0009", IssueDate: "2026-11-02" });
  expect(doc.LegalMonetaryTotal.PayableAmount).toBe("121.00");
  expect(doc).not.toHaveProperty("PaymentMeans");
  expect(doc).not.toHaveProperty("TaxPointDate");
  expect(problems(issued([S21], { type: "CREDIT_NOTE" }))).toEqual([{ code: "ORIGINAL_INVOICE" }]);
});

it("leaves payments out: only deposits paid before the invoice belong there", () => {
  const doc = checked(issued([S21], { paid: "21" }));
  expect(doc.LegalMonetaryTotal).toMatchObject({ PaidDepositsAmount: "0.00", PayableAmount: "121.00" });
});

it("tells exempt lines, lines not subject to VAT and the domestic reverse charge apart", () => {
  const doc = checked(issued([EXEMPT, { rate: null, vatCategory: "O" }]));
  expect(doc.VATApplicable).toBe("true");
  expect(list(doc.InvoiceLines.InvoiceLine).map((li) => [li.ClassifiedTaxCategory.VATApplicable, li.VATNote])).toEqual([
    ["true", "Insurance, Art. 135"],
    ["false", undefined],
  ]);
  expect(list(doc.TaxTotal.TaxSubTotal)).toHaveLength(2);

  const outside = checked(issued([{ rate: null, vatCategory: "O" }]));
  expect(outside.VATApplicable).toBe("false");
  expect(outside).not.toHaveProperty("TaxPointDate");

  const reverse = { rate: 0, vatCategory: "AE", exemptionReason: "Reverse charge" };
  const flagOf = (inv: IsdocInvoice) => checked(inv).TaxTotal.TaxSubTotal.TaxCategory.LocalReverseChargeFlag;
  expect(flagOf(issued([reverse], { billingSnapshot: CZ_BUYER }))).toBe("true");
  expect(flagOf(issued([reverse]))).toBeUndefined(); // the customer is in Slovakia
});

it("needs no unit and no VAT category, which older invoices do not have", () => {
  const doc = checked(issued([{ rate: 21, unitCode: null }]));
  expect(doc.InvoiceLines.InvoiceLine.InvoicedQuantity).toBe("1");
});

it("keeps an account outside Czechia and Slovakia as an IBAN only", () => {
  const { Details } = checked(issued([S21], { iban: "DE89 3704 0044 0532 0130 00", swift: null })).PaymentMeans.Payment;
  expect(Details.IBAN).toBe("DE89370400440532013000");
  expect([Details.ID, Details.BankCode, Details.BIC].filter((value) => typeof value === "string" && value)).toEqual([]);
});

it("has no file while something is missing, and says what", () => {
  expect(problems(issued([S21], { type: "PROFORMA" }))).toEqual([{ code: "PROFORMA" }]);
  expect(problems(issued([S21]), null)).toEqual(
    ["SELLER_NAME", "SELLER_COUNTRY", "SELLER_REG_NO", "SELLER_VAT_ID"].map((code) => ({ code })),
  );
  expect(problems(issued([S21], { billingSnapshot: null }))).toEqual([{ code: "BUYER_NAME" }, { code: "BUYER_COUNTRY" }]);
  expect(problems(issued([{ rate: null, description: " " }]))).toEqual([
    { code: "LINE_NAME", line: 1, item: " " },
    { code: "LINE_CATEGORY", line: 1, item: " " },
  ]);
  expect(problems(issued([S21], { grandTotal: "1" }))).toEqual([{ code: "AMOUNTS" }]);
  expect(problems(issued([S21], { baseCurrency: null, fxRateToBase: null }))).toEqual([{ code: "EXCHANGE_RATE" }]);
});

it("is named .isdoc", () => {
  expect(eInvoiceFileName("FV/2026/1", "isdoc")).toBe("FV-2026-1.isdoc");
});
