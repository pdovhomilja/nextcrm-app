/**
 * The UBL file of an issued invoice, checked against the rules of EN 16931 named in each test. The official
 * validation artefacts are not in the repo: `checked` holds our own version of the rules that every file must meet.
 */
import { Decimal } from "decimal.js";
import { convert } from "xmlbuilder2";
import { computeInvoiceTotals, computeLineTotal } from "@/lib/invoices/totals";
import { buildInvoiceUbl, ublFileName, type UblInvoice, type UblSettings } from "@/lib/invoices/ubl";

const SETTINGS: UblSettings = {
  companyName: "Dodavatel s.r.o.", companyAddress: "Dlouhá 1", companyCity: "Praha", companyZip: "110 00",
  companyCountry: "Česká republika", companyVatId: "CZ12345678", companyTaxId: null, companyRegNo: "12345678",
  iban: "CZ65 0800 0000 1920 0014 5399", swift: "GIBACZPX",
};

const EMPTY = { vatCategory: null, exemptionReason: null, vatexCode: null };
const S21 = { rate: 21, vatCategory: "S" };
const EXEMPT = { rate: 0, vatCategory: "E", exemptionReason: "Insurance, Art. 135", vatexCode: "VATEX-EU-135-1" };

type LineFields = {
  description?: string; quantity?: number | string; unitPrice?: number | string; discountPercent?: number | string;
  rate?: number | null; unitCode?: string | null; vatCategory?: string | null; exemptionReason?: string | null; vatexCode?: string | null;
};

/** An invoice as issuing stores it: amounts from lib/invoices/totals.ts. */
function invoice(lines: LineFields[], fields: Partial<UblInvoice> & { paid?: string } = {}): UblInvoice {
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

/** An element: its text, or what is in it. A repeated one is an array, which only `list` reads. */
type Xml = string & { [name: string]: Xml };

const list = (node: Xml | undefined): Xml[] => (node === undefined ? [] : Array.isArray(node) ? node : [node]);
const val = (node: Xml | string): string => (typeof node === "object" ? node["#"] : node);
const amount = (node: Xml) => new Decimal(val(node));
const sum = (nodes: Xml[]) => nodes.reduce((total, node) => total.add(val(node)), new Decimal(0));

// The order of the UBL 2.1 schemas, as listed on docs.peppol.eu (elements we never write are left out)
const ROOT_ORDER = {
  Invoice: [
    "cbc:CustomizationID", "cbc:ID", "cbc:IssueDate", "cbc:DueDate", "cbc:InvoiceTypeCode", "cbc:Note", "cbc:TaxPointDate",
    "cbc:DocumentCurrencyCode", "cac:BillingReference", "cac:AccountingSupplierParty", "cac:AccountingCustomerParty",
    "cac:PaymentMeans", "cac:TaxTotal", "cac:LegalMonetaryTotal", "cac:InvoiceLine",
  ],
  CreditNote: [
    "cbc:CustomizationID", "cbc:ID", "cbc:IssueDate", "cbc:TaxPointDate", "cbc:CreditNoteTypeCode", "cbc:Note",
    "cbc:DocumentCurrencyCode", "cac:BillingReference", "cac:AccountingSupplierParty", "cac:AccountingCustomerParty",
    "cac:PaymentMeans", "cac:TaxTotal", "cac:LegalMonetaryTotal", "cac:CreditNoteLine",
  ],
};
const ORDER: Record<string, string[]> = {
  "cac:PostalAddress": ["cbc:StreetName", "cbc:CityName", "cbc:PostalZone", "cbc:CountrySubentity", "cac:Country"],
  "cac:Party": ["cac:PostalAddress", "cac:PartyTaxScheme", "cac:PartyLegalEntity"],
  "cac:PartyTaxScheme": ["cbc:CompanyID", "cac:TaxScheme"],
  "cac:PartyLegalEntity": ["cbc:RegistrationName", "cbc:CompanyID"],
  "cac:PaymentMeans": ["cbc:PaymentMeansCode", "cbc:PaymentDueDate", "cbc:PaymentID", "cac:PayeeFinancialAccount"],
  "cac:PayeeFinancialAccount": ["cbc:ID", "cac:FinancialInstitutionBranch"],
  "cac:TaxTotal": ["cbc:TaxAmount", "cac:TaxSubtotal"],
  "cac:TaxSubtotal": ["cbc:TaxableAmount", "cbc:TaxAmount", "cac:TaxCategory"],
  "cac:TaxCategory": ["cbc:ID", "cbc:Percent", "cbc:TaxExemptionReasonCode", "cbc:TaxExemptionReason", "cac:TaxScheme"],
  "cac:LegalMonetaryTotal": [
    "cbc:LineExtensionAmount", "cbc:TaxExclusiveAmount", "cbc:TaxInclusiveAmount", "cbc:PrepaidAmount", "cbc:PayableAmount",
  ],
  "cac:InvoiceLine": ["cbc:ID", "cbc:InvoicedQuantity", "cbc:LineExtensionAmount", "cac:Item", "cac:Price"],
  "cac:CreditNoteLine": ["cbc:ID", "cbc:CreditedQuantity", "cbc:LineExtensionAmount", "cac:Item", "cac:Price"],
  "cac:Item": ["cbc:Name", "cac:ClassifiedTaxCategory"],
  "cac:ClassifiedTaxCategory": ["cbc:ID", "cbc:Percent", "cac:TaxScheme"],
  "cac:Price": ["cbc:PriceAmount", "cac:AllowanceCharge"],
  "cac:AllowanceCharge": ["cbc:ChargeIndicator", "cbc:Amount", "cbc:BaseAmount"],
};

function checkOrder(node: Xml, order: string[], name: string) {
  const children = Object.keys(node).filter((key) => !key.startsWith("@") && key !== "#");
  expect([name, children]).toEqual([name, order.filter((key) => children.includes(key))]);
  for (const child of children) {
    if (ORDER[child]) list(node[child]).forEach((n) => checkOrder(n, ORDER[child], child));
  }
}

/** Parses the file, which must be well-formed, and checks the rules that hold for every invoice. */
function checked(source: UblInvoice, settings = SETTINGS): Xml {
  const result = buildInvoiceUbl(source, settings);
  if ("problems" in result) throw new Error(JSON.stringify(result.problems));
  const document = convert(result.xml, { format: "object" }) as unknown as Xml;
  const kind = document.Invoice ? "Invoice" : "CreditNote";
  const doc = document[kind];
  checkOrder(doc, ROOT_ORDER[kind], kind);
  expect(result.xml).not.toMatch(/<([\w:]+)[^>]*><\/\1>|<[\w:]+[^>]*\/>/); // no empty element

  const seller = doc["cac:AccountingSupplierParty"]["cac:Party"];
  const buyer = doc["cac:AccountingCustomerParty"]["cac:Party"];
  const lines = list(doc[`cac:${kind}Line`]);
  const subtotals = list(doc["cac:TaxTotal"]["cac:TaxSubtotal"]);
  const totals = doc["cac:LegalMonetaryTotal"];
  const vat = doc["cac:TaxTotal"]["cbc:TaxAmount"];

  expect(doc["cbc:CustomizationID"]).toBe("urn:cen.eu:en16931:2017"); // BR-01
  for (const required of ["cbc:ID", "cbc:IssueDate", `cbc:${kind}TypeCode`, "cbc:DocumentCurrencyCode"]) {
    expect(doc[required]).toBeTruthy(); // BR-02 to BR-05
  }
  for (const party of [seller, buyer]) {
    expect(party["cac:PartyLegalEntity"]["cbc:RegistrationName"]).toBeTruthy(); // BR-06, BR-07
    expect(party["cac:PostalAddress"]["cac:Country"]["cbc:IdentificationCode"]).toMatch(/^[A-Z]{2}$/); // BR-08 to BR-11
  }
  expect(lines.length).toBeGreaterThan(0); // BR-16
  for (const line of lines) {
    const quantity = line["cbc:InvoicedQuantity"] ?? line["cbc:CreditedQuantity"];
    expect(line["cbc:ID"]).toBeTruthy(); // BR-21
    expect(quantity["@unitCode"]).toBeTruthy(); // BR-22, BR-23
    expect(line["cac:Item"]["cbc:Name"]).toBeTruthy(); // BR-25
    expect(line["cac:Item"]["cac:ClassifiedTaxCategory"]["cbc:ID"]).toBeTruthy(); // BR-CO-4
    const price = amount(line["cac:Price"]["cbc:PriceAmount"]);
    expect(price.isNegative()).toBe(false); // BR-26, BR-27
    // BR-24 and the definition of BT-131
    expect(amount(line["cbc:LineExtensionAmount"]).toFixed(2)).toBe(price.mul(val(quantity)).toFixed(2));
  }

  const eq = (a: Decimal, b: Decimal) => expect(a.toFixed(2)).toBe(b.toFixed(2));
  eq(amount(totals["cbc:LineExtensionAmount"]), sum(lines.map((l) => l["cbc:LineExtensionAmount"]))); // BR-CO-10
  eq(amount(totals["cbc:TaxExclusiveAmount"]), amount(totals["cbc:LineExtensionAmount"])); // BR-CO-13
  eq(amount(vat), sum(subtotals.map((s) => s["cbc:TaxAmount"]))); // BR-CO-14
  eq(amount(totals["cbc:TaxInclusiveAmount"]), amount(totals["cbc:TaxExclusiveAmount"]).add(val(vat))); // BR-CO-15
  eq(amount(totals["cbc:PayableAmount"]), amount(totals["cbc:TaxInclusiveAmount"]).sub(val(totals["cbc:PrepaidAmount"] ?? "0"))); // BR-CO-16
  if (kind === "Invoice" && amount(totals["cbc:PayableAmount"]).gt(0)) expect(doc["cbc:DueDate"]).toBeTruthy(); // BR-CO-25

  const group = (category: Xml) => `${category["cbc:ID"]} ${category["cbc:Percent"]}`;
  const inGroup = (key: string) => lines.filter((l) => group(l["cac:Item"]["cac:ClassifiedTaxCategory"]) === key);
  const groups = subtotals.map((s) => group(s["cac:TaxCategory"]));
  expect(new Set(groups).size).toBe(groups.length); // BR-CO-18, BR-S-01, BR-Z-01, BR-E-01…: each group once
  expect(new Set(lines.map((l) => group(l["cac:Item"]["cac:ClassifiedTaxCategory"])))).toEqual(new Set(groups));
  subtotals.forEach((subtotal, i) => {
    const category = subtotal["cac:TaxCategory"];
    const percent = new Decimal(category["cbc:Percent"] ?? 0);
    eq(amount(subtotal["cbc:TaxableAmount"]), sum(inGroup(groups[i]).map((l) => l["cbc:LineExtensionAmount"]))); // BR-S-08…
    // BR-CO-17, BR-S-09, with the tolerance of the official validation: less than 1 unit of the currency
    const expected = amount(subtotal["cbc:TaxableAmount"]).mul(percent).div(100);
    expect(amount(subtotal["cbc:TaxAmount"]).sub(expected.toDecimalPlaces(2)).abs().lt(1)).toBe(true);
    const hasReason = Boolean(category["cbc:TaxExemptionReason"] ?? category["cbc:TaxExemptionReasonCode"]);
    expect([groups[i], hasReason]).toEqual([groups[i], !["S", "Z"].includes(category["cbc:ID"])]); // BR-S-10, BR-Z-10, BR-E-10…
    expect([groups[i], percent.gt(0)]).toEqual([groups[i], category["cbc:ID"] === "S"]); // BR-S-05, BR-Z-05, BR-E-05…
    expect(category["cbc:Percent"] === undefined).toBe(category["cbc:ID"] === "O"); // BR-48, BR-O-05
  });

  for (const [, currency] of Array.from(result.xml.matchAll(/currencyID="([^"]*)"/g))) expect(currency).toBe(source.currency);
  // BR-DEC: two decimals at most, outside of prices
  for (const [, decimals] of Array.from(result.xml.replace(/<cac:Price>[^]*?<\/cac:Price>/g, "").matchAll(/Amount currencyID="...">-?\d+\.(\d+)</g))) {
    expect(decimals).toHaveLength(2);
  }
  return doc;
}

const problems = (source: UblInvoice, settings: UblSettings | null = SETTINGS) => {
  const result = buildInvoiceUbl(source, settings);
  return "problems" in result ? result.problems : [];
};
const codes = (...args: Parameters<typeof problems>) => problems(...args).map((p) => p.code);

it("writes an invoice with the standard rate", () => {
  const doc = checked(invoice([{ ...S21, quantity: "1.5", unitPrice: "1000" }], { publicNotes: "Thank you" }));
  expect(doc).toMatchObject({
    "cbc:ID": "2026-0001",
    "cbc:IssueDate": "2026-12-01",
    "cbc:DueDate": "2026-12-15",
    "cbc:InvoiceTypeCode": "380",
    "cbc:Note": "Thank you",
    "cbc:TaxPointDate": "2026-11-30",
    "cbc:DocumentCurrencyCode": "CZK",
    "cac:AccountingSupplierParty": {
      "cac:Party": {
        "cac:PostalAddress": {
          "cbc:StreetName": "Dlouhá 1", "cbc:CityName": "Praha", "cbc:PostalZone": "110 00",
          "cac:Country": { "cbc:IdentificationCode": "CZ" },
        },
        "cac:PartyTaxScheme": { "cbc:CompanyID": "CZ12345678", "cac:TaxScheme": { "cbc:ID": "VAT" } },
        "cac:PartyLegalEntity": { "cbc:RegistrationName": "Dodavatel s.r.o.", "cbc:CompanyID": "12345678" },
      },
    },
    "cac:AccountingCustomerParty": {
      "cac:Party": {
        "cac:PostalAddress": { "cbc:CityName": "Bratislava", "cac:Country": { "cbc:IdentificationCode": "SK" } },
        "cac:PartyTaxScheme": { "cbc:CompanyID": "SK2020202020" },
        "cac:PartyLegalEntity": { "cbc:RegistrationName": "Odběratel a.s.", "cbc:CompanyID": "87654321" },
      },
    },
    "cac:PaymentMeans": {
      "cbc:PaymentMeansCode": "30",
      "cbc:PaymentID": "20260001",
      "cac:PayeeFinancialAccount": {
        "cbc:ID": "CZ6508000000192000145399", "cac:FinancialInstitutionBranch": { "cbc:ID": "GIBACZPX" },
      },
    },
    "cac:TaxTotal": {
      "cbc:TaxAmount": { "@currencyID": "CZK", "#": "315.00" },
      "cac:TaxSubtotal": { "cac:TaxCategory": { "cbc:ID": "S", "cbc:Percent": "21" } },
    },
    "cac:LegalMonetaryTotal": { "cbc:TaxInclusiveAmount": { "#": "1815.00" }, "cbc:PayableAmount": { "#": "1815.00" } },
    "cac:InvoiceLine": {
      "cbc:ID": "1",
      "cbc:InvoicedQuantity": { "@unitCode": "HUR", "#": "1.5" },
      "cbc:LineExtensionAmount": { "#": "1500.00" },
      "cac:Item": { "cbc:Name": "Consulting" },
    },
  });
});

it("leaves out the tax point date when it is the issue date (BT-7)", () => {
  const date = new Date("2026-12-01T00:00:00Z");
  expect(checked(invoice([S21], { issueDate: date, taxableSupplyDate: date }))["cbc:TaxPointDate"]).toBeUndefined();
});

it("takes the bank account of the invoice before the one of the settings", () => {
  const means = checked(invoice([S21], { iban: "SK3112000000198742637541", swift: "TATRSKBX" }))["cac:PaymentMeans"];
  expect(means["cac:PayeeFinancialAccount"]).toEqual({
    "cbc:ID": "SK3112000000198742637541", "cac:FinancialInstitutionBranch": { "cbc:ID": "TATRSKBX" },
  });
  // Never the IBAN of one with the BIC of the other
  expect(checked(invoice([S21], { iban: "SK3112000000198742637541" }))["cac:PaymentMeans"]["cac:PayeeFinancialAccount"]).toEqual({
    "cbc:ID": "SK3112000000198742637541",
  });
  expect(checked(invoice([S21], { swift: "TATRSKBX" }))["cac:PaymentMeans"]["cac:PayeeFinancialAccount"]).toEqual({
    "cbc:ID": "CZ6508000000192000145399", "cac:FinancialInstitutionBranch": { "cbc:ID": "GIBACZPX" },
  });
  // BR-49, BR-61: without an account it is no credit transfer
  const none = { ...SETTINGS, iban: null, swift: null };
  expect(checked(invoice([S21]), none)["cac:PaymentMeans"]).toEqual({ "cbc:PaymentMeansCode": "1", "cbc:PaymentID": "20260001" });
  expect(checked(invoice([S21], { variableSymbol: null }), none)["cac:PaymentMeans"]).toBeUndefined();
});

it("breaks VAT down by category and rate (BR-S-08, BR-CO-14)", () => {
  const doc = checked(invoice([S21, { ...S21, rate: 12, unitPrice: 50 }, { ...S21, unitPrice: 10 }, EXEMPT]));
  expect(list(doc["cac:TaxTotal"]["cac:TaxSubtotal"]).map((s) => [
    s["cac:TaxCategory"]["cbc:ID"], s["cac:TaxCategory"]["cbc:Percent"], val(s["cbc:TaxableAmount"]), val(s["cbc:TaxAmount"]),
  ])).toEqual([["S", "21", "110.00", "23.10"], ["S", "12", "50.00", "6.00"], ["E", "0", "100.00", "0.00"]]);
});

describe("a 0 % line", () => {
  const taxCategory = (line: LineFields) => {
    const doc = checked(invoice([{ rate: 0, ...line }]));
    return [doc["cac:TaxTotal"]["cac:TaxSubtotal"]["cac:TaxCategory"], doc];
  };

  it.each([
    ["Z", {}, {}],
    ["E", { exemptionReason: "Insurance" }, { "cbc:TaxExemptionReason": "Insurance" }],
    ["AE", { vatexCode: "VATEX-EU-AE" }, { "cbc:TaxExemptionReasonCode": "VATEX-EU-AE" }],
    ["G", { exemptionReason: "Export", vatexCode: "VATEX-EU-G" }, { "cbc:TaxExemptionReasonCode": "VATEX-EU-G", "cbc:TaxExemptionReason": "Export" }],
  ])("is written with category %s", (vatCategory, reason, written) => {
    expect(taxCategory({ vatCategory, ...reason })[0]).toEqual({
      "cbc:ID": vatCategory, "cbc:Percent": "0", ...written, "cac:TaxScheme": { "cbc:ID": "VAT" },
    });
  });

  it("not subject to VAT has no rate and no VAT IDs (BR-O-02, BR-O-05)", () => {
    const [category, doc] = taxCategory({ vatCategory: "O", exemptionReason: "Outside the scope" });
    expect(category).toEqual({ "cbc:ID": "O", "cbc:TaxExemptionReason": "Outside the scope", "cac:TaxScheme": { "cbc:ID": "VAT" } });
    expect(doc["cac:AccountingSupplierParty"]["cac:Party"]["cac:PartyTaxScheme"]).toBeUndefined();
    expect(doc["cac:AccountingCustomerParty"]["cac:Party"]["cac:PartyTaxScheme"]).toBeUndefined();
    expect(codes(invoice([{ rate: 0, vatCategory: "O", exemptionReason: "x" }]), { ...SETTINGS, companyRegNo: null })).toEqual(["SELLER_REG_NO"]); // BR-CO-26
  });

  it("not subject to VAT cannot stand beside other categories (BR-O-11 to BR-O-14)", () => {
    expect(codes(invoice([{ rate: 0, vatCategory: "O", exemptionReason: "x" }, S21]))).toEqual(["MIXED_WITH_O"]);
  });

  it("of an intra-Community supply needs the country of delivery, which is not stored (BR-IC-12)", () => {
    expect(codes(invoice([{ rate: 0, vatCategory: "K", vatexCode: "VATEX-EU-IC" }]))).toEqual(["DELIVERY_COUNTRY"]);
  });

  it("cannot have two reasons in one category: the breakdown holds one (BR-E-01)", () => {
    expect(problems(invoice([EXEMPT, EXEMPT, { ...EXEMPT, exemptionReason: "Education" }]))).toEqual([{ code: "MIXED_REASONS", category: "E" }]);
  });
});

it("writes a line discount as a discount of the price (BT-146 to BT-148)", () => {
  const line = checked(invoice([{ ...S21, quantity: 3, unitPrice: "33.3333", discountPercent: "12.5" }]))["cac:InvoiceLine"];
  expect(val(line["cbc:LineExtensionAmount"])).toBe("87.50");
  expect(line["cac:Price"]).toEqual({
    "cbc:PriceAmount": { "@currencyID": "CZK", "#": "29.1666375" },
    "cac:AllowanceCharge": {
      "cbc:ChargeIndicator": "false",
      "cbc:Amount": { "@currencyID": "CZK", "#": "4.1666625" },
      "cbc:BaseAmount": { "@currencyID": "CZK", "#": "33.3333" },
    },
  });
  const tiny = checked(invoice([{ ...S21, quantity: 1000, unitPrice: "0.0001", discountPercent: "99.99" }]))["cac:InvoiceLine"];
  expect(val(tiny["cac:Price"]["cbc:PriceAmount"])).toBe("0.00000001"); // not 1e-8
  checked(invoice([{ ...S21, discountPercent: 100 }]));
});

it("writes what was paid and what is left (BT-113, BT-115)", () => {
  expect(checked(invoice([S21], { paid: "21.50" }))["cac:LegalMonetaryTotal"]).toMatchObject({
    "cbc:TaxInclusiveAmount": { "#": "121.00" }, "cbc:PrepaidAmount": { "#": "21.50" }, "cbc:PayableAmount": { "#": "99.50" },
  });
  // An overpaid invoice is stored with nothing left to pay, which BR-CO-16 does not allow
  expect(codes(invoice([S21], { paid: "130", balanceDue: "0" }))).toEqual(["OVERPAID"]);
});

describe("a credit note", () => {
  it("is a CreditNote with positive amounts", () => {
    const doc = checked(invoice([S21], { type: "CREDIT_NOTE" }));
    expect(doc).toMatchObject({
      "cbc:CreditNoteTypeCode": "381",
      "cbc:TaxPointDate": "2026-11-30",
      // UBL has the due date of a credit note here. It is not paid to the account of the seller
      "cac:PaymentMeans": { "cbc:PaymentMeansCode": "1", "cbc:PaymentDueDate": "2026-12-15", "cbc:PaymentID": "20260001" },
      "cac:LegalMonetaryTotal": { "cbc:PayableAmount": { "#": "121.00" } },
      "cac:CreditNoteLine": { "cbc:CreditedQuantity": { "@unitCode": "HUR", "#": "1" } },
    });
    expect(doc["cac:BillingReference"]).toBeUndefined();
  });

  it("names the invoice it corrects (BR-55), but not the one it was duplicated from", () => {
    const original = { type: "INVOICE", number: "2026-0000", issueDate: new Date("2026-10-01T00:00:00Z") } as const;
    expect(checked(invoice([S21], { type: "CREDIT_NOTE", originalInvoice: original }))["cac:BillingReference"]).toEqual({
      "cac:InvoiceDocumentReference": { "cbc:ID": "2026-0000", "cbc:IssueDate": "2026-10-01" },
    });
    for (const [type, originalInvoice] of [
      ["CREDIT_NOTE", { ...original, type: "CREDIT_NOTE" }], ["CREDIT_NOTE", { ...original, number: null }], ["INVOICE", original],
    ] as const) {
      expect(checked(invoice([S21], { type, originalInvoice }))["cac:BillingReference"]).toBeUndefined();
    }
  });
});

it("never makes an invoice of a proforma", () => {
  expect(codes(invoice([S21], { type: "PROFORMA" }))).toEqual(["PROFORMA"]);
});

it("writes a foreign currency in every amount", () => {
  expect(checked(invoice([S21], { currency: "EUR" }))["cbc:DocumentCurrencyCode"]).toBe("EUR"); // `checked` reads every currencyID
});

it("writes any text as text", () => {
  const hostile = `</cbc:Name><cbc:X a="1">&nbsp; &amp; & ]]> <!-- ' "`;
  const source = invoice([{ ...S21, description: hostile }], {
    publicNotes: "a\u0000b\u000Bc\uD800d\uFFFEe\tf\n😀 Ařぬ", // the first four are not allowed in XML 1.0
    number: "1&<2>",
    billingSnapshot: { name: hostile, country: "SK", street: "  " },
  });
  checked(source);
  const { xml } = buildInvoiceUbl(source, SETTINGS) as { xml: string };
  const escaped = `&lt;/cbc:Name&gt;&lt;cbc:X a=&quot;1&quot;&gt;&amp;nbsp; &amp;amp; &amp; ]]&gt; &lt;!-- ' &quot;`;
  expect(xml).toContain(`<cbc:Name>${escaped}</cbc:Name>`);
  expect(xml).toContain(`<cbc:RegistrationName>${escaped}</cbc:RegistrationName>`);
  expect(xml).toContain("<cbc:Note>abcde\tf\n😀 Ařぬ</cbc:Note>");
  expect(xml).toContain("<cbc:ID>1&amp;&lt;2&gt;</cbc:ID>");
});

it.each([
  ["Orders #45 #46", "Orders # 45 #46"],
  ["#1, #2, #3", "# 1, #2, #3"],
  ["#4\r\n5#", "# 4\r\n5#"], // read as #4\n5#
  ["#AAA# Hello", "# AAA# Hello"], // the code would be valid, but the user has not chosen one
  ["#😀ab#", "# 😀ab#"],
  ["Order #45", "Order #45"],
  ["Orders #1234 #46 #47", "Orders #1234 #46 #47"], // only the first two # count
])("keeps the note %j from being read as a subject code (BR-CL-08)", (publicNotes, written) => {
  const { xml } = buildInvoiceUbl(invoice([S21], { publicNotes }), SETTINGS) as { xml: string };
  expect(xml).toContain(`<cbc:Note>${written}</cbc:Note>`);
});

it("leaves out a reason that its category cannot have (BR-S-10, BR-Z-10)", () => {
  checked(invoice([{ ...S21, exemptionReason: "Left over" }, S21, { rate: 0, vatCategory: "Z", vatexCode: "VATEX-EU-G" }]));
});

describe("missing data", () => {
  const buyer = (fields: object) => ({ billingSnapshot: { name: "Buyer", country: "SK", vat_id: "SK2020202020", ...fields } });

  it("names the line", () => {
    expect(problems(invoice([S21, { ...S21, description: "Travel", unitCode: null }, { rate: 21 }, { rate: 21, vatCategory: "E", vatexCode: "VATEX-EU-O" }, { rate: 0, vatCategory: "AE" }, { rate: 0, vatCategory: "S" }]))).toEqual([
      { code: "LINE_UNIT", line: 2, item: "Travel" }, // BR-23
      { code: "LINE_CATEGORY", line: 3, item: "Consulting" }, // BR-CO-4
      { code: "LINE_RATE", line: 4, item: "Consulting" }, // BR-E-05
      { code: "LINE_REASON", line: 5, item: "Consulting" }, // BR-AE-10
      { code: "LINE_RATE", line: 6, item: "Consulting" }, // BR-S-05
    ]);
  });

  it.each([
    ["SELLER_NAME", { companyName: " " }], // BR-06
    ["SELLER_COUNTRY", { companyCountry: null }], // BR-09
    ["SELLER_COUNTRY", { companyCountry: "Atlantis" }],
    ["SELLER_TAX_ID", { companyVatId: null }], // BR-S-02
    ["SELLER_VAT_PREFIX", { companyVatId: "12345678" }], // BR-CO-9
  ])("%s of the settings %p", (code, settings) => {
    expect(codes(invoice([S21]), { ...SETTINGS, ...settings })).toEqual([code]);
  });

  it("a due date while something is left to pay (BR-CO-25), and the name of an item (BR-25)", () => {
    expect(codes(invoice([S21], { dueDate: null }))).toEqual(["DUE_DATE"]);
    checked(invoice([S21], { dueDate: null, paid: "121" }));
    expect(codes(invoice([{ ...S21, description: "\u0001 \u0002" }]))).toEqual(["LINE_NAME"]); // nothing left in XML
    expect(codes(invoice([{ ...EXEMPT, exemptionReason: "\u0001", vatexCode: null }]))).toEqual(["LINE_REASON"]);
    expect(codes(invoice([S21]), { ...SETTINGS, companyName: "\u0001" })).toEqual(["SELLER_NAME"]);
    expect(problems(invoice([{ ...S21, description: " " }]))).toEqual([{ code: "LINE_NAME", line: 1, item: " " }]);
  });

  it("without any settings", () => {
    expect(codes(invoice([S21]), null)).toEqual(["SELLER_NAME", "SELLER_COUNTRY", "SELLER_TAX_ID", "SELLER_REG_NO"]);
  });

  it("a tax ID stands in for the VAT ID, but not for an export (BR-E-02, BR-G-02, BR-CO-26)", () => {
    const noVatId = { ...SETTINGS, companyVatId: null, companyTaxId: "8001011234" };
    expect(checked(invoice([EXEMPT]), noVatId)["cac:AccountingSupplierParty"]["cac:Party"]["cac:PartyTaxScheme"]).toEqual({
      "cbc:CompanyID": "8001011234", "cac:TaxScheme": { "cbc:ID": "TAX" },
    });
    expect(codes(invoice([EXEMPT]), { ...noVatId, companyRegNo: null })).toEqual(["SELLER_REG_NO"]);
    expect(codes(invoice([{ rate: 0, vatCategory: "G", vatexCode: "VATEX-EU-G" }]), noVatId)).toEqual(["SELLER_VAT_ID"]);
  });

  it.each([
    ["BUYER_NAME", { billingSnapshot: null }], // BR-07: an invoice older than the snapshot
    ["BUYER_COUNTRY", buyer({ country: null })], // BR-11
    ["BUYER_COUNTRY", buyer({ country: "Neverland" })],
    ["BUYER_VAT_PREFIX", buyer({ vat_id: "2020202020" })], // BR-CO-9
  ])("%s of the customer", (code, fields) => {
    expect(codes(invoice([S21], fields))[0]).toBe(code);
  });

  it("reverse charge needs a VAT ID or a registration number of the customer (BR-AE-02)", () => {
    const reverse = [{ rate: 0, vatCategory: "AE", vatexCode: "VATEX-EU-AE" }];
    expect(codes(invoice(reverse, buyer({ vat_id: null })))).toEqual(["BUYER_ID"]);
    checked(invoice(reverse, buyer({ vat_id: null, registration_id: "87654321" })));
    checked(invoice([S21], buyer({ vat_id: null }))); // a private person
  });

  it("a Greek VAT ID starts with EL", () => {
    checked(invoice([S21], buyer({ country: "Greece", vat_id: "EL123456789" })));
  });
});

describe("amounts", () => {
  it("rounded on each line stay within what the official validation accepts (BR-CO-17)", () => {
    // 10 x 0.02 of VAT, although 21 % of 1.10 is 0.23
    const doc = checked(invoice(Array(10).fill({ ...S21, unitPrice: "0.11" })));
    expect(val(doc["cac:TaxTotal"]["cbc:TaxAmount"])).toBe("0.20");
  });

  it("rounded on so many lines that the VAT is off by 1 or more are not exported (BR-CO-17)", () => {
    // 21 % of 0.07 is 0.0147, so each line loses 0.0047: 212 lines lose 1.00
    expect(codes(invoice(Array(211).fill({ ...S21, unitPrice: "0.07" })))).toEqual([]);
    expect(codes(invoice(Array(213).fill({ ...S21, unitPrice: "0.07" })))).toEqual(["VAT_ROUNDING"]);
  });

  it.each([
    ["a total", { grandTotal: "120" }], ["the VAT", { vatTotal: "20" }], ["the subtotal", { subtotal: "99" }], ["the balance", { balanceDue: "100" }],
  ])("are never adjusted: %s that does not add up", (_name, fields) => {
    expect(codes(invoice([S21], fields))).toEqual(["AMOUNTS"]);
  });

  it("of a line that do not follow from its rate are not exported", () => {
    const source = invoice([S21]);
    source.lineItems[0].taxRateSnapshot = 12;
    expect(codes(source)).toEqual(["AMOUNTS"]);
  });
});

it("names the file after the invoice, without the characters that file names cannot hold", () => {
  expect(["2026-0001", "FV/2026\\1", "č. 5", "../x"].map(ublFileName)).toEqual(["2026-0001.xml", "FV-2026-1.xml", "č.-5.xml", "..-x.xml"]);
});
