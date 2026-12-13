import { getPdfStrings } from "@/lib/invoices/pdf/i18n";

// The PDF language is the stored language of the user who issues the invoice; for Czech that is "cz".
it.each([
  ["cz", "Faktura", "Datum splatnosti"],
  ["en", "Invoice", "Due Date"],
  ["de", "Invoice", "Due Date"], // no German PDF texts yet
])("invoice texts for the stored language %s", (stored, title, dueDate) => {
  expect(getPdfStrings(stored)).toMatchObject({ invoice: title, dueDate });
});
