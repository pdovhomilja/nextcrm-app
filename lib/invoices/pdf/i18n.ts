import { countryCode } from "@/lib/invoices/country";

export interface PdfStrings {
  invoice: string;
  creditNote: string;
  proforma: string;
  originalInvoice: string;
  issueDate: string;
  dueDate: string;
  taxableSupplyDate: string;
  supplier: string;
  customer: string;
  vatId: string;
  regId: string;
  description: string;
  qty: string;
  unitPrice: string;
  discount: string;
  vat: string;
  lineTotal: string;
  subtotal: string;
  vatTotal: string;
  grandTotal: string;
  paymentInstructions: string;
  bank: string;
  iban: string;
  swift: string;
  variableSymbol: string;
  page: string;
  of: string;
}

const EN: PdfStrings = {
  invoice: "Invoice",
  creditNote: "Credit Note",
  proforma: "Proforma Invoice",
  originalInvoice: "Original Invoice",
  issueDate: "Issue Date",
  dueDate: "Due Date",
  taxableSupplyDate: "Taxable Supply Date",
  supplier: "Supplier",
  customer: "Customer",
  vatId: "VAT",
  regId: "ID",
  description: "Description",
  qty: "Qty",
  unitPrice: "Unit Price",
  discount: "Discount",
  vat: "VAT",
  lineTotal: "Total",
  subtotal: "Subtotal",
  vatTotal: "VAT Total",
  grandTotal: "Grand Total",
  paymentInstructions: "Payment Instructions",
  bank: "Bank",
  iban: "IBAN",
  swift: "SWIFT",
  variableSymbol: "Variable Symbol",
  page: "Page",
  of: "of",
};

const CZ: PdfStrings = {
  invoice: "Faktura",
  creditNote: "Dobropis",
  proforma: "Proforma faktura",
  originalInvoice: "Původní faktura",
  issueDate: "Datum vystavení",
  dueDate: "Datum splatnosti",
  taxableSupplyDate: "Datum zdanitelného plnění",
  supplier: "Dodavatel",
  customer: "Odběratel",
  vatId: "DIČ",
  regId: "IČO",
  description: "Popis",
  qty: "Množství",
  unitPrice: "Cena za jednotku",
  discount: "Sleva",
  vat: "DPH",
  lineTotal: "Celkem",
  subtotal: "Mezisoučet",
  vatTotal: "DPH celkem",
  grandTotal: "Celkem k úhradě",
  paymentInstructions: "Platební údaje",
  bank: "Banka",
  iban: "IBAN",
  swift: "SWIFT",
  variableSymbol: "Variabilní symbol",
  page: "Strana",
  of: "z",
};

/** The languages that have PDF texts, named as in the `Language` enum. */
export const PDF_LANGUAGES = ["en", "cz"] as const;
export type PdfLanguage = (typeof PDF_LANGUAGES)[number];

const bundles: Record<PdfLanguage, PdfStrings> = { en: EN, cz: CZ };

export function getPdfStrings(language: string): PdfStrings {
  return bundles[language as PdfLanguage] ?? EN;
}

/** The country of an account is free text. An unknown or missing one gives English. */
export function pdfLanguageForCountry(country: string | null | undefined): PdfLanguage {
  return ["CZ", "SK"].includes(countryCode(country) ?? "") ? "cz" : "en";
}

/**
 * The language the PDF of an invoice is printed in: the one the user picked, else the one of the
 * customer's country, which issuing saves in the billing snapshot. An issued invoice with neither is
 * older than the field, when every PDF came out in English, so it stays English.
 */
export function invoicePdfLanguage(invoice: {
  status: string;
  pdfLanguage: string | null;
  billingSnapshot: unknown;
  account: { billing_country: string | null } | null;
}): PdfLanguage {
  if (invoice.pdfLanguage) return invoice.pdfLanguage as PdfLanguage;
  if (invoice.status === "DRAFT") return pdfLanguageForCountry(invoice.account?.billing_country);
  return (invoice.billingSnapshot as { pdf_language?: PdfLanguage } | null)?.pdf_language ?? "en";
}
