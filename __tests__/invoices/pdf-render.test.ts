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

function render(overrides: Partial<InvoicePdfData>): { text: string; fonts: string[] } {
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
