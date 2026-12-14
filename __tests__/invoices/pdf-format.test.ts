import { formatPdfDate, formatPdfMoney, formatPdfNumber } from "@/lib/invoices/pdf/format";

const NBSP = "\u00a0";

it.each([
  // stored value, Czech, English
  ["3025", "3 025,00", "3025.00"],
  ["1050.5", "1 050,50", "1050.50"],
  ["0", "0,00", "0.00"],
  ["999.99", "999,99", "999.99"],
  ["-1234.5", "-1 234,50", "-1234.50"],
  // unit prices have up to four decimals, and all are shown
  ["0.1234", "0,1234", "0.1234"],
  ["1234567.125", "1 234 567,125", "1234567.125"],
  // more digits than a float can hold
  ["999999999999.99", "999 999 999 999,99", "999999999999.99"],
  ["9999999999.9999", "9 999 999 999,9999", "9999999999.9999"],
])("prints the amount %s with two decimals or more", (value, czech, english) => {
  expect(formatPdfMoney(value, "cz")).toBe(czech.replace(/ /g, NBSP));
  expect(formatPdfMoney(value, "en")).toBe(english);
});

it.each([
  ["2", "2", "2"],
  ["1.5", "1,5", "1.5"],
  ["0.0001", "0,0001", "0.0001"],
  ["12345.6789", "12 345,6789", "12345.6789"],
])("prints the quantity or rate %s without adding decimals", (value, czech, english) => {
  expect(formatPdfNumber(value, "cz")).toBe(czech.replace(/ /g, NBSP));
  expect(formatPdfNumber(value, "en")).toBe(english);
});

it("prints dates in the PDF language", () => {
  expect(formatPdfDate("2026-12-04", "cz")).toBe(`4.${NBSP}12.${NBSP}2026`);
  expect(formatPdfDate("2026-01-31", "cz")).toBe(`31.${NBSP}1.${NBSP}2026`);
  expect(formatPdfDate("2026-12-04", "en")).toBe("2026-12-04");
});
