import { buildInvoicePdfData } from "@/lib/invoices/pdf/build-pdf-data";

const SETTINGS = { bankName: "Settings bank", iban: "CZ6508000000192000145399", swift: "GIBACZPX" };
const pdfData = (bank: { bankName?: string; iban?: string; swift?: string } = {}, settings: object = SETTINGS) => {
  const invoice = {
    number: "2026-0001", issueDate: new Date("2026-12-01T00:00:00Z"), account: { name: "Buyer" }, lineItems: [],
    bankName: null, iban: null, swift: null, ...bank,
  } as unknown as Parameters<typeof buildInvoicePdfData>[0];
  return buildInvoicePdfData(invoice, settings as Parameters<typeof buildInvoicePdfData>[1], "en");
};
const payment = (bank: Parameters<typeof pdfData>[0]) => pdfData(bank).payment;

it("prints the bank details of the settings only when the invoice has no IBAN, and then all of them", () => {
  expect(payment({})).toEqual(SETTINGS);
  expect(payment({ iban: "" })).toEqual(SETTINGS);
  expect(payment({ bankName: "Own bank", swift: "TATRSKBX" })).toEqual(SETTINGS);
  expect(payment({ iban: "SK3112000000198742637541" })).toEqual({ iban: "SK3112000000198742637541" });
});

it("takes the footer text from the settings", () => {
  expect(pdfData({}, { ...SETTINGS, footerText: "Registered in Prague" }).footerText).toBe("Registered in Prague");
  expect(pdfData({}, { ...SETTINGS, footerText: null }).footerText).toBeUndefined();
});
