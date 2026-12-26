import { Decimal } from "decimal.js";
import { countryCode } from "@/lib/invoices/country";
import { creditedInvoice } from "@/lib/invoices/credit-note";
import {
  amountsAddUp, clean, day, decimal, group, text,
  type EInvoiceProblem, type Party, type UblInvoice, type UblSettings,
} from "@/lib/invoices/ubl";

export type IsdocInvoice = UblInvoice & { id: string; baseCurrency: string | null; fxRateToBase: { toString(): string } | null };

const countryName = new Intl.DisplayNames(["cs"], { type: "region" });

/** An element that the schema requires, empty when nothing is known. */
const required = (name: string, value: string | null | undefined) => text(name, value) || `<${name}></${name}>`;
const flag = (name: string, value: boolean) => text(name, String(value));

const party = (p: Party) => {
  const country = countryCode(p.country)!;
  return group(
    "Party",
    `<PartyIdentification>${required("ID", p.registration_id)}</PartyIdentification>`,
    group("PartyName", required("Name", p.name)),
    group(
      "PostalAddress",
      required("StreetName", p.street), // with the number, which is not stored apart from the street
      required("BuildingNumber", null),
      required("CityName", p.city),
      required("PostalZone", p.zip),
      group("Country", text("IdentificationCode", country), text("Name", countryName.of(country))),
    ),
    p.vat_id ? group("PartyTaxScheme", text("CompanyID", p.vat_id), text("TaxScheme", "VAT")) : "",
    p.tax_id && p.tax_id !== p.vat_id ? group("PartyTaxScheme", text("CompanyID", p.tax_id), text("TaxScheme", "TIN")) : "",
  );
};

/** The domestic account number in a Czech or Slovak IBAN: "CZ65 0800 0000 1920 0014 5399" is 19-2000145399/0800. */
function domesticAccount(iban: string) {
  const [, bankCode, prefix, number] = /^(?:CZ|SK)\d{2}(\d{4})(\d{6})(\d{10})$/.exec(iban) ?? [];
  if (!bankCode) return { bankCode: null, id: null };
  return { bankCode, id: [prefix, number].map((part) => part.replace(/^0+/, "")).filter(Boolean).join("-") };
}

/**
 * The ISDOC 6.0.2 file of an issued invoice or credit note, or everything that keeps it from being one. Nothing is
 * guessed, and no amount is changed. "A." and "4." are the chapters of the standard, https://isdoc.github.io/doc/isdoc.pdf
 */
export function buildInvoiceIsdoc(
  invoice: IsdocInvoice,
  settings: UblSettings | null,
): { xml: string } | { problems: EInvoiceProblem[] } {
  if (invoice.type === "PROFORMA") return { problems: [{ code: "PROFORMA" }] };

  const problems: EInvoiceProblem[] = [];
  const check = (ok: unknown, problem: EInvoiceProblem) => {
    if (!ok) problems.push(problem);
  };

  const seller: Party = {
    name: clean(settings?.companyName),
    street: settings?.companyAddress,
    city: settings?.companyCity,
    zip: settings?.companyZip,
    country: settings?.companyCountry,
    vat_id: clean(settings?.companyVatId),
    tax_id: clean(settings?.companyTaxId),
    registration_id: clean(settings?.companyRegNo),
  };
  const snapshot = (invoice.billingSnapshot ?? {}) as Party;
  const buyer: Party = { ...snapshot, vat_id: clean(snapshot.vat_id), tax_id: clean(snapshot.tax_id) };

  check(seller.name, { code: "SELLER_NAME" });
  check(countryCode(seller.country), { code: "SELLER_COUNTRY" });
  check(seller.registration_id, { code: "SELLER_REG_NO" });
  check(seller.vat_id || decimal(invoice.vatTotal).isZero(), { code: "SELLER_VAT_ID" });
  check(clean(buyer.name), { code: "BUYER_NAME" });
  check(countryCode(buyer.country), { code: "BUYER_COUNTRY" });

  const domestic = countryCode(seller.country) === "CZ" && countryCode(buyer.country) === "CZ";
  const lines = invoice.lineItems.map((li, index) => {
    const at = { line: index + 1, item: li.description };
    check(clean(li.description), { code: "LINE_NAME", ...at });
    // Without both it is unknown whether the line is subject to VAT
    check(li.vatCategory || li.taxRateSnapshot !== null, { code: "LINE_CATEGORY", ...at });
    return {
      ...li,
      quantity: decimal(li.quantity),
      unitPrice: decimal(li.unitPrice),
      discountPercent: decimal(li.discountPercent),
      taxRate: decimal(li.taxRateSnapshot),
      net: decimal(li.lineSubtotal),
      vat: decimal(li.lineVat),
      vatApplicable: li.vatCategory !== "O",
      reverseCharge: li.vatCategory === "AE" && domestic,
    };
  });
  check(amountsAddUp(invoice, lines), { code: "AMOUNTS" });

  const isCreditNote = invoice.type === "CREDIT_NOTE";
  const original = creditedInvoice(invoice);
  check(!isCreditNote || original, { code: "ORIGINAL_INVOICE" }); // 4.1.1

  const isForeign = invoice.currency !== invoice.baseCurrency;
  const fxRate = isForeign ? decimal(invoice.fxRateToBase) : new Decimal(1);
  check(invoice.baseCurrency && fxRate.gt(0), { code: "EXCHANGE_RATE" });

  if (problems.length > 0) return { problems };

  const local = (value: Decimal) => value.mul(fxRate).toDecimalPlaces(2);
  // 4.1.2 and 4.1.3: only an invoice in a foreign currency has each amount in both
  const curr = (name: string, value: Decimal) => (isForeign ? text(`${name}Curr`, value.toFixed(2)) : "");
  const amount = (name: string, value: Decimal) => text(name, value.toFixed(2));
  const price = (name: string, value: Decimal) => text(name, value.mul(fxRate).toDecimalPlaces(6).toFixed());
  const zero = new Decimal(0);

  // A.10 and A.11: the totals are the sums of the rates, also after the conversion
  const groups = new Map<string, typeof lines>();
  for (const li of lines) {
    const key = `${li.taxRate} ${li.vatApplicable} ${li.reverseCharge}`;
    groups.set(key, [...(groups.get(key) ?? []), li]);
  }
  const sum = (values: Decimal[]) => values.reduce((total, value) => total.add(value), zero);
  const rates = Array.from(groups.values()).map((members) => {
    const net = sum(members.map((li) => li.net));
    const vat = sum(members.map((li) => li.vat));
    return { ...members[0], net, vat, localNet: local(net), localVat: local(vat) };
  });
  const net = decimal(invoice.subtotal);
  const vat = decimal(invoice.vatTotal);
  const total = decimal(invoice.grandTotal);
  const localNet = sum(rates.map((rate) => rate.localNet));
  const localVat = sum(rates.map((rate) => rate.localVat));
  const localTotal = localNet.add(localVat);

  const vatApplicable = lines.some((li) => li.vatApplicable);

  // The IBAN is where the customer pays, so a credit note does not have it. 42 is a transfer to an account
  const bank = invoice.iban ? invoice : settings; // as on the PDF
  const iban = isCreditNote ? null : clean(bank?.iban)?.replace(/\s/g, "");
  const account = domesticAccount(iban ?? "");

  const content = [
    text("DocumentType", isCreditNote ? "2" : "1"),
    text("ID", invoice.number),
    text("UUID", invoice.id),
    text("IssuingSystem", "NextCRM"),
    text("IssueDate", day(invoice.issueDate)),
    // A.5: not on a credit note, nor on a document that is not subject to VAT
    isCreditNote || !vatApplicable ? "" : text("TaxPointDate", day(invoice.taxableSupplyDate)),
    flag("VATApplicable", vatApplicable),
    required("ElectronicPossibilityAgreementReference", null),
    text("Note", invoice.publicNotes),
    text("LocalCurrencyCode", invoice.baseCurrency),
    isForeign ? text("ForeignCurrencyCode", invoice.currency) : "",
    text("CurrRate", fxRate.toFixed()),
    text("RefCurrRate", "1"),
    group("AccountingSupplierParty", party(seller)),
    group("AccountingCustomerParty", party(buyer)),
    original
      ? group(
          "OriginalDocumentReferences",
          group("OriginalDocumentReference", text("ID", original.number), text("IssueDate", day(original.issueDate))),
        )
      : "",
    group(
      "InvoiceLines",
      ...lines.map((li, index) => {
        const unitPrice = li.unitPrice.mul(new Decimal(100).sub(li.discountPercent)).div(100);
        const gross = li.net.add(li.vat);
        return group(
          "InvoiceLine",
          text("ID", String(index + 1)),
          text("InvoicedQuantity", li.quantity.toFixed(), li.unitCode ? ["unitCode", li.unitCode] : undefined),
          curr("LineExtensionAmount", li.net),
          amount("LineExtensionAmount", local(li.net)),
          li.discountPercent.isZero()
            ? ""
            : amount("LineExtensionAmountBeforeDiscount", local(li.unitPrice.mul(li.quantity))),
          curr("LineExtensionAmountTaxInclusive", gross),
          amount("LineExtensionAmountTaxInclusive", local(li.net).add(local(li.vat))),
          amount("LineExtensionTaxAmount", local(li.vat)),
          price("UnitPrice", unitPrice),
          price("UnitPriceTaxInclusive", unitPrice.mul(li.taxRate.div(100).add(1))),
          group(
            "ClassifiedTaxCategory",
            text("Percent", li.taxRate.toFixed()),
            text("VATCalculationMethod", "0"), // from the amount without VAT
            flag("VATApplicable", li.vatApplicable),
          ),
          text("VATNote", li.exemptionReason),
          group("Item", text("Description", li.description)),
        );
      }),
    ),
    group(
      "TaxTotal",
      ...rates.map((rate) => {
        const { localNet, localVat } = rate;
        const figures = (prefix: string, net: Decimal, vat: Decimal, localNet: Decimal, localVat: Decimal) =>
          [
            curr(`${prefix}TaxableAmount`, net), amount(`${prefix}TaxableAmount`, localNet),
            curr(`${prefix}TaxAmount`, vat), amount(`${prefix}TaxAmount`, localVat),
            curr(`${prefix}TaxInclusiveAmount`, net.add(vat)), amount(`${prefix}TaxInclusiveAmount`, localNet.add(localVat)),
          ].join("");
        return group(
          "TaxSubTotal",
          figures("", rate.net, rate.vat, localNet, localVat),
          figures("AlreadyClaimed", zero, zero, zero, zero),
          figures("Difference", rate.net, rate.vat, localNet, localVat),
          group(
            "TaxCategory",
            text("Percent", rate.taxRate.toFixed()),
            flag("VATApplicable", rate.vatApplicable),
            rate.reverseCharge ? flag("LocalReverseChargeFlag", true) : "",
          ),
        );
      }),
      curr("TaxAmount", vat),
      amount("TaxAmount", localVat),
    ),
    group(
      "LegalMonetaryTotal",
      ...(
        [
          ["TaxExclusiveAmount", localNet, net],
          ["TaxInclusiveAmount", localTotal, total],
          ["AlreadyClaimedTaxExclusiveAmount", zero, zero],
          ["AlreadyClaimedTaxInclusiveAmount", zero, zero],
          ["DifferenceTaxExclusiveAmount", localNet, net],
          ["DifferenceTaxInclusiveAmount", localTotal, total],
          // Only deposits paid before the invoice count here, not the payments of the invoice itself
          ["PaidDepositsAmount", zero, zero],
          ["PayableAmount", localTotal, total],
        ] as const
      ).map(([name, inLocal, inForeign]) => amount(name, inLocal) + curr(name, inForeign)),
    ),
    iban
      ? group(
          "PaymentMeans",
          group(
            "Payment",
            amount("PaidAmount", localTotal),
            text("PaymentMeansCode", "42"),
            invoice.dueDate
              ? group(
                  "Details",
                  text("PaymentDueDate", day(invoice.dueDate)),
                  required("ID", account.id),
                  required("BankCode", account.bankCode),
                  required("Name", null),
                  text("IBAN", iban),
                  required("BIC", bank?.swift),
                  text("VariableSymbol", invoice.variableSymbol),
                )
              : "",
          ),
        )
      : "",
  ].join("");

  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="http://isdoc.cz/namespace/2013" version="6.0.2">${content}</Invoice>\n`,
  };
}
