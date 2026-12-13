export interface PdfStrings {
  invoice: string;
  creditNote: string;
  proforma: string;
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
  issueDate: "Issue Date",
  dueDate: "Due Date",
  taxableSupplyDate: "Taxable Supply Date",
  supplier: "Supplier",
  customer: "Customer",
  vatId: "VAT ID",
  regId: "Reg. ID",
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

const bundles: Record<string, PdfStrings> = { en: EN, cz: CZ }; // by the stored user language

export function getPdfStrings(locale: string): PdfStrings {
  return bundles[locale] ?? EN;
}
