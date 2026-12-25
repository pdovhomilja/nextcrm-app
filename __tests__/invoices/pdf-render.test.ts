import { execFileSync } from "node:child_process";
import path from "node:path";
import type { InvoicePdfData } from "@/lib/invoices/pdf/templates/default-invoice";

const DATA: InvoicePdfData = {
  type: "INVOICE",
  number: "INV-2026-0001",
  issueDate: "2026-12-14",
  locale: "en",
  currency: "EUR",
  supplier: { name: "Sample Supplier" },
  customer: { name: "Sample Customer" },
  lineItems: [],
  subtotal: "0",
  vatTotal: "0",
  grandTotal: "0",
  vatBreakdown: [],
};

function render(overrides: Partial<InvoicePdfData>): { text: string; fonts: string[]; images: number } {
  const script = path.join(__dirname, "render-pdf-text.mts");
  const out = execFileSync(process.execPath, ["--import", "tsx", script], {
    input: JSON.stringify({ ...DATA, ...overrides }),
    encoding: "utf8",
  });
  return JSON.parse(out);
}

const names = (...all: string[]) =>
  all.map((description, position) => ({
    position, description, quantity: "1", unitPrice: "1", discountPercent: "0", taxRate: "0", lineTotal: "1",
  }));

it("prints names in every Latin and Cyrillic language of the app", () => {
  const printed = [
    "Žluťoučký kůň úpěl ďábelské ódy",
    "ŤUHÝK, ŇADRA, ŘEŘICHA, Ľubochňa, Ŕúbaň",
    "Müßiggänger & Söhne Großhandel",
    "Їжачок і Ґудзик «Є»",
    "Ærø Blåbærsyltetøy",
    "Żółć, Kőrös, Șanț, İstanbul ğış",
  ];
  const { text, fonts } = render({ customer: { name: printed[0] }, publicNotes: printed.join("\n") });
  for (const name of printed) expect(text).toContain(name);
  expect(text).toContain(`Customer\n${printed[0]}`);
  expect(fonts).toEqual(expect.arrayContaining(["NotoSans-Regular", "NotoSans-Bold"]));
}, 30_000);

// The text of the PDF lists the words from left to right, so an Arabic name reads backwards here.
it("prints Arabic names from right to left, with numbers and Latin words kept in order", () => {
  const { text, fonts } = render({
    customer: { name: "شركة النور للتجارة" },
    lineItems: names("شركة ABC Trading 2026 (فرع دبي)", "Office كرسي مكتب"),
  });
  expect(text).toContain("للتجارة النور شركة");
  expect(text).toContain("(دبي فرع) ABC Trading 2026 شركة");
  expect(text).toContain("Office مكتب كرسي");
  expect(fonts).toContain("Vazirmatn-Regular");
}, 30_000);

it("prints the Czech texts with their diacritics", () => {
  const { text } = render({
    locale: "cz",
    dueDate: "2026-12-28",
    taxableSupplyDate: "2026-12-14",
    payment: { variableSymbol: "20260001" },
    customer: { name: "Zákazník", regId: "00000002", vatId: "CZ00000002" },
  });
  for (const label of [
    "Faktura", "Datum vystavení", "Datum splatnosti", "Datum zdanitelného plnění", "Dodavatel", "Odběratel",
    "Množství", "Cena za jednotku", "Mezisoučet", "Celkem k úhradě", "Platební údaje", "Variabilní symbol: 20260001",
    "IČO: 00000002", "DIČ: CZ00000002",
  ]) expect(text).toContain(label);
}, 30_000);

it("labels the company numbers in English", () => {
  const { text } = render({ customer: { name: "Customer", regId: "00000002", vatId: "CZ00000002" } });
  expect(text).toContain("\nID: 00000002\nVAT: CZ00000002\n");
}, 30_000);

const LARGE: Partial<InvoicePdfData> = {
  dueDate: "2026-12-28",
  // Positions are stored from 0, the printed numbers start at 1
  lineItems: [
    { position: 0, description: "Chair", quantity: "2", unitPrice: "1250", discountPercent: "12.5", taxRate: "21", lineTotal: "2646.88" },
    { position: 3, description: "Screw", quantity: "1234.5", unitPrice: "0.1234", discountPercent: "0", taxRate: "0", lineTotal: "152.34" },
  ],
  subtotal: "2339.84",
  vatTotal: "459.38",
  grandTotal: "12345678.9",
  vatBreakdown: [{ rate: "21", base: "2187.5", vat: "459.38" }, { rate: "0", base: "152.34", vat: "0" }],
};
const lines = (locale: string) =>
  render({ ...LARGE, locale }).text.split("\n").map((l) => l.replace(/[\s\u00a0]+/g, " ").trim());

it("prints Czech dates and amounts, and numbers the lines from 1", () => {
  expect(lines("cz")).toEqual(expect.arrayContaining([
    "14. 12. 2026", "28. 12. 2026",
    "1 Chair 2 1 250,00 12,5% 21% 2 646,88 EUR",
    "2 Screw 1 234,5 0,1234 0% 0% 152,34 EUR",
    "Mezisoučet 2 339,84 EUR", "DPH 21% 459,38 EUR", "DPH 0% 0,00 EUR", "Celkem k úhradě 12 345 678,90 EUR",
  ]));
}, 30_000);

it("keeps the English dates and amounts, with two decimals everywhere", () => {
  expect(lines("en")).toEqual(expect.arrayContaining([
    "2026-12-14", "2026-12-28",
    "1 Chair 2 1250.00 12.5% 21% 2646.88 EUR",
    "2 Screw 1234.5 0.1234 0% 0% 152.34 EUR",
    "Subtotal 2339.84 EUR", "VAT 21% 459.38 EUR", "VAT 0% 0.00 EUR", "Grand Total 12345678.90 EUR",
  ]));
}, 30_000);

it("prints the logo when there is one", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  expect(render({}).images).toBe(0);
  const withLogo = render({ logo: `data:image/png;base64,${png}` });
  expect(withLogo.images).toBeGreaterThan(0);
  expect(withLogo.text).toContain("INV-2026-0001");
});

// The words of the footer are all different, so that a lost or a repeated one shows
const words = (count: number) => Array.from({ length: count }, (_, i) => `f${i}`).join(" ");

it("prints the footer text of the settings once, at the end of the last page", () => {
  const { text } = render({
    lineItems: names(...Array.from({ length: 50 }, (_, i) => `Item ${i}`)), publicNotes: "Thank you", footerText: `First line\n${words(200)}`,
  });
  const [, last] = text.split("Page 1 of 2");
  expect(text.match(/First line/g)).toHaveLength(1);
  expect(last).toMatch(/Item 49[^]*Grand Total[^]*Thank you\s+First line\s+f0 f1 [^]*f199\s+Page 2 of 2/);
}, 30_000);

it("continues a footer text that does not fit on the page on the next one", () => {
  const { text } = render({ footerText: Array.from({ length: 200 }, (_, i) => `f${i}`).join("\n") });
  expect(text.match(/\bf\d+\b/g)).toEqual(Array.from({ length: 200 }, (_, i) => `f${i}`));
  expect(text).toContain("Page 2 of");
}, 30_000);

it("prints the number of the original invoice under the number of a credit note", () => {
  const creditNote = { type: "CREDIT_NOTE", number: "CN-1", originalInvoiceNumber: "INV-7" } as const;
  expect(render({ ...creditNote, locale: "cz" }).text).toMatch(/Dobropis\s+CN-1\s+Původní faktura\s+INV-7/);
  expect(render(creditNote).text).toMatch(/Credit Note\s+CN-1\s+Original Invoice\s+INV-7/);
  expect(render({}).text).not.toContain("Original");
}, 30_000);
