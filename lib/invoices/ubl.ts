import { Decimal } from "decimal.js";
import type { Prisma } from "@prisma/client";
import { COUNTRY_CODES, countryCode } from "@/lib/invoices/country";
import { creditedInvoice } from "@/lib/invoices/credit-note";
import { needsExemptionReason, vatProblem } from "@/lib/invoices/einvoice";
import { computeInvoiceTotals, computeLineTotal } from "@/lib/invoices/totals";

/** What the UBL file is made of, all of it stored on the issued invoice. */
export const UBL_INCLUDE = {
  lineItems: { orderBy: { position: "asc" } },
  originalInvoice: { select: { type: true, number: true, issueDate: true } },
} satisfies Prisma.InvoicesInclude;

export const ISSUED_WHERE = {
  number: { not: null },
  issueDate: { not: null },
  status: { notIn: ["DRAFT", "CANCELLED"] },
} satisfies Prisma.InvoicesWhereInput;

type Amount = { toString(): string };

export interface UblInvoice {
  type: string;
  number: string | null;
  issueDate: Date | null;
  taxableSupplyDate: Date | null;
  dueDate: Date | null;
  currency: string;
  subtotal: Amount;
  vatTotal: Amount;
  grandTotal: Amount;
  paidTotal: Amount;
  balanceDue: Amount;
  billingSnapshot: unknown;
  iban: string | null;
  swift: string | null;
  variableSymbol: string | null;
  publicNotes: string | null;
  originalInvoice: { type: string; number: string | null; issueDate: Date | null } | null;
  lineItems: {
    description: string;
    quantity: Amount;
    unitPrice: Amount;
    discountPercent: Amount;
    taxRateSnapshot: Amount | null;
    unitCode: string | null;
    vatCategory: string | null;
    exemptionReason: string | null;
    vatexCode: string | null;
    lineSubtotal: Amount;
    lineVat: Amount;
  }[];
}

/** The seller, taken from the current settings as on the PDF. */
export type UblSettings = Record<
  | "companyName" | "companyAddress" | "companyCity" | "companyZip" | "companyCountry"
  | "companyVatId" | "companyTaxId" | "companyRegNo" | "iban" | "swift",
  string | null
>;

/** Why an invoice has no UBL or ISDOC file. The texts are in `EInvoice.problems`. */
export type EInvoiceProblem =
  | {
      code:
        | "PROFORMA" | "DUE_DATE" | "AMOUNTS" | "VAT_ROUNDING" | "OVERPAID" | "DELIVERY_COUNTRY" | "MIXED_WITH_O"
        | "SELLER_NAME" | "SELLER_COUNTRY" | "SELLER_VAT_ID" | "SELLER_TAX_ID" | "SELLER_REG_NO" | "SELLER_VAT_PREFIX"
        | "BUYER_NAME" | "BUYER_COUNTRY" | "BUYER_ID" | "BUYER_VAT_PREFIX" | "ORIGINAL_INVOICE" | "EXCHANGE_RATE";
    }
  | { code: "LINE_NAME" | "LINE_UNIT" | "LINE_CATEGORY" | "LINE_RATE" | "LINE_REASON"; line: number; item: string }
  | { code: "MIXED_REASONS"; category: string };

export const decimal = (value: Amount | null) => new Decimal(value?.toString() ?? 0);
export const day = (date: Date | null) => date?.toISOString().slice(0, 10);

// VAT IDs of Greece and of Northern Ireland do not start with an ISO code
const hasVatPrefix = (vatId: string) => [...COUNTRY_CODES, "EL", "XI"].includes(vatId.slice(0, 2));

// XML 1.0 has no way to write these, not even escaped
const NOT_IN_XML = new RegExp("[^\\t\\n\\r\\u0020-\\uD7FF\\uE000-\\uFFFD\\u{10000}-\\u{10FFFF}]", "gu");
const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escape = (text: string) => text.replace(/[&<>"]/g, (char) => ESCAPES[char]);
/** The text as the file has it, or null when nothing is left of it. */
export const clean = (text: string | null | undefined) => text?.replace(NOT_IN_XML, "").trim() || null;

const NOTE_CODE = new RegExp("^([^#]*#)((?:[^#\\r]|\\r\\n?){3}#)", "u");

/** An element with text, or nothing without a text. */
export function text(name: string, value: string | null | undefined, attribute?: [string, string]): string {
  const content = escape(clean(value) ?? "");
  return content && `<${name}${attribute ? ` ${attribute[0]}="${escape(attribute[1])}"` : ""}>${content}</${name}>`;
}
/** An element with elements, or nothing without any. */
export function group(name: string, ...children: string[]): string {
  const content = children.join("");
  return content && `<${name}>${content}</${name}>`;
}

const taxScheme = (id: string) => group("cac:TaxScheme", text("cbc:ID", id));

export interface Party {
  name?: string | null;
  street?: string | null;
  city?: string | null;
  zip?: string | null;
  state?: string | null;
  country?: string | null;
  vat_id?: string | null;
  tax_id?: string | null;
  registration_id?: string | null;
}

const party = (p: Party) =>
  group(
    "cac:Party",
    group(
      "cac:PostalAddress",
      text("cbc:StreetName", p.street),
      text("cbc:CityName", p.city),
      text("cbc:PostalZone", p.zip),
      text("cbc:CountrySubentity", p.state),
      group("cac:Country", text("cbc:IdentificationCode", countryCode(p.country))),
    ),
    p.vat_id ? group("cac:PartyTaxScheme", text("cbc:CompanyID", p.vat_id), taxScheme("VAT")) : "",
    p.tax_id ? group("cac:PartyTaxScheme", text("cbc:CompanyID", p.tax_id), taxScheme("TAX")) : "",
    group("cac:PartyLegalEntity", text("cbc:RegistrationName", p.name), text("cbc:CompanyID", p.registration_id)),
  );

/** Whether the stored amounts follow from the lines, as they do since issuing computes them. */
export function amountsAddUp(
  invoice: Pick<UblInvoice, "subtotal" | "vatTotal" | "grandTotal">,
  lines: (Parameters<typeof computeLineTotal>[0] & { lineSubtotal: Amount; lineVat: Amount })[],
): boolean {
  const totals = computeInvoiceTotals(lines);
  return (
    totals.subtotal.eq(invoice.subtotal.toString()) &&
    totals.vatTotal.eq(invoice.vatTotal.toString()) &&
    totals.grandTotal.eq(invoice.grandTotal.toString()) &&
    lines.every((li) => {
      const { lineSubtotal, lineVat } = computeLineTotal(li);
      return lineSubtotal.eq(li.lineSubtotal.toString()) && lineVat.eq(li.lineVat.toString());
    })
  );
}

/**
 * The UBL 2.1 file of an issued invoice after EN 16931, or everything that keeps it from being one. Nothing is
 * guessed, and no amount is changed: the BR codes are the rules of the standard.
 */
export function buildInvoiceUbl(
  invoice: UblInvoice,
  settings: UblSettings | null,
): { xml: string } | { problems: EInvoiceProblem[] } {
  if (invoice.type === "PROFORMA") return { problems: [{ code: "PROFORMA" }] };

  const problems: EInvoiceProblem[] = [];
  const check = (ok: unknown, problem: EInvoiceProblem) => {
    if (!ok) problems.push(problem);
  };

  const lines = invoice.lineItems.map((li) => {
    const withReason = needsExemptionReason(li.vatCategory ?? ""); // BR-S-10, BR-Z-10
    return {
      ...li,
      quantity: decimal(li.quantity),
      unitPrice: decimal(li.unitPrice),
      discountPercent: decimal(li.discountPercent),
      taxRate: decimal(li.taxRateSnapshot), // issuing leaves it empty on a line without a tax rate, which has no VAT
      exemptionReason: withReason ? clean(li.exemptionReason) : null,
      vatexCode: withReason ? li.vatexCode : null,
    };
  });
  const categories = new Set(lines.map((li) => li.vatCategory));
  const notSubjectToVat = categories.has("O");

  const seller: Party = {
    name: clean(settings?.companyName),
    street: settings?.companyAddress,
    city: settings?.companyCity,
    zip: settings?.companyZip,
    country: settings?.companyCountry,
    // BR-O-02 forbids the VAT IDs on an invoice that is not subject to VAT
    vat_id: notSubjectToVat ? null : clean(settings?.companyVatId),
    tax_id: clean(settings?.companyTaxId),
    registration_id: clean(settings?.companyRegNo),
  };
  check(seller.name, { code: "SELLER_NAME" }); // BR-06
  check(countryCode(seller.country), { code: "SELLER_COUNTRY" }); // BR-09
  if (seller.vat_id) check(hasVatPrefix(seller.vat_id), { code: "SELLER_VAT_PREFIX" }); // BR-CO-09
  else if (categories.has("G")) check(false, { code: "SELLER_VAT_ID" }); // BR-G-02
  else {
    check(notSubjectToVat || seller.tax_id, { code: "SELLER_TAX_ID" }); // BR-S-02, BR-Z-02, BR-E-02, BR-AE-02
    check(seller.registration_id, { code: "SELLER_REG_NO" }); // BR-CO-26
  }

  const snapshot = (invoice.billingSnapshot ?? {}) as Party;
  const buyer: Party = {
    ...snapshot,
    name: clean(snapshot.name),
    vat_id: notSubjectToVat ? null : clean(snapshot.vat_id),
    tax_id: null,
    registration_id: clean(snapshot.registration_id),
  };
  check(buyer.name, { code: "BUYER_NAME" }); // BR-07
  check(countryCode(buyer.country), { code: "BUYER_COUNTRY" }); // BR-11
  if (buyer.vat_id) check(hasVatPrefix(buyer.vat_id), { code: "BUYER_VAT_PREFIX" }); // BR-CO-09
  else if (categories.has("AE")) check(buyer.registration_id, { code: "BUYER_ID" }); // BR-AE-02

  lines.forEach((li, index) => {
    const at = { line: index + 1, item: li.description };
    check(clean(li.description), { code: "LINE_NAME", ...at }); // BR-25
    check(li.unitCode, { code: "LINE_UNIT", ...at }); // BR-23
    check(li.vatCategory, { code: "LINE_CATEGORY", ...at }); // BR-CO-04
    const problem = vatProblem(li, li.taxRate);
    if (problem) check(false, { code: problem, ...at }); // BR-S-05, BR-E-05, BR-E-10 and the same of the other categories
  });
  check(!categories.has("K"), { code: "DELIVERY_COUNTRY" }); // BR-IC-12
  check(!notSubjectToVat || categories.size === 1, { code: "MIXED_WITH_O" }); // BR-O-11 to BR-O-14

  // BR-CO-10 to BR-CO-16: the stored amounts must follow from each other
  const paid = decimal(invoice.paidTotal);
  const overpaid = paid.gt(invoice.grandTotal.toString());
  check(!overpaid, { code: "OVERPAID" });
  const consistent =
    amountsAddUp(invoice, lines) &&
    (overpaid || decimal(invoice.grandTotal).sub(paid).eq(invoice.balanceDue.toString())) &&
    lines.every((li) => !li.unitPrice.isNegative());
  check(consistent, { code: "AMOUNTS" });

  check(invoice.dueDate || decimal(invoice.balanceDue).lte(0), { code: "DUE_DATE" }); // BR-CO-25

  // One VAT breakdown for each category and rate, with one reason
  const groups = new Map<string, typeof lines>();
  for (const li of lines) {
    const key = `${li.vatCategory} ${li.taxRate}`;
    groups.set(key, [...(groups.get(key) ?? []), li]);
  }
  const breakdown = Array.from(groups.values()).map((members) => {
    const [first] = members;
    const base = members.reduce((sum, li) => sum.add(li.lineSubtotal.toString()), new Decimal(0));
    const vat = members.reduce((sum, li) => sum.add(li.lineVat.toString()), new Decimal(0));
    const oneReason = members.every((li) => li.exemptionReason === first.exemptionReason && li.vatexCode === first.vatexCode);
    if (first.vatCategory) check(oneReason, { code: "MIXED_REASONS", category: first.vatCategory });
    // BR-CO-17. NextCRM rounds the VAT of each line, the standard that of the sum. The official validation accepts a
    // difference below 1
    const expected = base.mul(first.taxRate).div(100).toDecimalPlaces(2);
    if (consistent) check(vat.sub(expected).abs().lt(1), { code: "VAT_ROUNDING" });
    return { ...first, base, vat };
  });

  if (problems.length > 0) return { problems };

  const amount = (name: string, value: Amount) => text(name, decimal(value).toFixed(2), ["currencyID", invoice.currency]);
  // Without an argument toFixed() keeps all decimals, and never writes 1e-8
  const price = (name: string, value: Decimal) => text(name, value.toFixed(), ["currencyID", invoice.currency]);
  const percent = (li: { vatCategory: string | null; taxRate: Decimal }) =>
    li.vatCategory === "O" ? "" : text("cbc:Percent", li.taxRate.toFixed());

  const isCreditNote = invoice.type === "CREDIT_NOTE";
  const kind = isCreditNote ? "CreditNote" : "Invoice";
  // BR-CL-08: three characters between the first two # are read as a subject code, as in "Orders #45 #46". With a space
  // after the first # they are four. The parser reads \r\n as one character
  const note = text("cbc:Note", clean(invoice.publicNotes)?.replace(NOTE_CODE, "$1 $2"));
  const issueDate = day(invoice.issueDate);
  const taxPointDate = day(invoice.taxableSupplyDate) === issueDate ? "" : text("cbc:TaxPointDate", day(invoice.taxableSupplyDate));

  // The IBAN is where the customer pays, so a credit note does not have it. 30 is a credit transfer, 1 "not defined"
  const bank = invoice.iban ? invoice : settings; // as on the PDF
  const iban = isCreditNote ? null : clean(bank?.iban)?.replace(/\s/g, "");
  const paymentDetails =
    (isCreditNote ? text("cbc:PaymentDueDate", day(invoice.dueDate)) : "") +
    text("cbc:PaymentID", invoice.variableSymbol) +
    group(
      "cac:PayeeFinancialAccount",
      text("cbc:ID", iban),
      iban ? group("cac:FinancialInstitutionBranch", text("cbc:ID", bank?.swift)) : "",
    );

  const original = creditedInvoice(invoice);

  const content = [
    text("cbc:CustomizationID", "urn:cen.eu:en16931:2017"),
    text("cbc:ID", invoice.number),
    text("cbc:IssueDate", issueDate),
    ...(isCreditNote
      ? [taxPointDate, text("cbc:CreditNoteTypeCode", "381"), note]
      : [text("cbc:DueDate", day(invoice.dueDate)), text("cbc:InvoiceTypeCode", "380"), note, taxPointDate]),
    text("cbc:DocumentCurrencyCode", invoice.currency),
    original?.number
      ? group(
          "cac:BillingReference",
          group("cac:InvoiceDocumentReference", text("cbc:ID", original.number), text("cbc:IssueDate", day(original.issueDate))),
        )
      : "",
    group("cac:AccountingSupplierParty", party(seller)),
    group("cac:AccountingCustomerParty", party(buyer)),
    paymentDetails && `<cac:PaymentMeans>${text("cbc:PaymentMeansCode", iban ? "30" : "1")}${paymentDetails}</cac:PaymentMeans>`,
    group(
      "cac:TaxTotal",
      amount("cbc:TaxAmount", invoice.vatTotal),
      ...breakdown.map((tax) =>
        group(
          "cac:TaxSubtotal",
          amount("cbc:TaxableAmount", tax.base),
          amount("cbc:TaxAmount", tax.vat),
          group(
            "cac:TaxCategory",
            text("cbc:ID", tax.vatCategory),
            percent(tax),
            text("cbc:TaxExemptionReasonCode", tax.vatexCode),
            text("cbc:TaxExemptionReason", tax.exemptionReason),
            taxScheme("VAT"),
          ),
        ),
      ),
    ),
    group(
      "cac:LegalMonetaryTotal",
      amount("cbc:LineExtensionAmount", invoice.subtotal),
      amount("cbc:TaxExclusiveAmount", invoice.subtotal),
      amount("cbc:TaxInclusiveAmount", invoice.grandTotal),
      paid.isZero() ? "" : amount("cbc:PrepaidAmount", paid),
      amount("cbc:PayableAmount", invoice.balanceDue),
    ),
    ...lines.map((li, index) => {
      const discount = li.unitPrice.mul(li.discountPercent).div(100);
      return group(
        `cac:${kind}Line`,
        text("cbc:ID", String(index + 1)),
        text(isCreditNote ? "cbc:CreditedQuantity" : "cbc:InvoicedQuantity", li.quantity.toFixed(), ["unitCode", li.unitCode!]),
        amount("cbc:LineExtensionAmount", li.lineSubtotal),
        group(
          "cac:Item",
          text("cbc:Name", li.description),
          group("cac:ClassifiedTaxCategory", text("cbc:ID", li.vatCategory), percent(li), taxScheme("VAT")),
        ),
        group(
          "cac:Price",
          price("cbc:PriceAmount", li.unitPrice.sub(discount)),
          discount.isZero()
            ? ""
            : group(
                "cac:AllowanceCharge",
                text("cbc:ChargeIndicator", "false"),
                price("cbc:Amount", discount),
                price("cbc:BaseAmount", li.unitPrice),
              ),
        ),
      );
    }),
  ].join("");

  const ns = "urn:oasis:names:specification:ubl:schema:xsd:";
  return {
    xml:
      `<?xml version="1.0" encoding="UTF-8"?>\n<${kind} xmlns="${ns}${kind}-2" xmlns:cac="${ns}CommonAggregateComponents-2" ` +
      `xmlns:cbc="${ns}CommonBasicComponents-2">${content}</${kind}>\n`,
  };
}
