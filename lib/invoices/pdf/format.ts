import { Decimal } from "decimal.js";

const NBSP = " "; // keeps a date or an amount on one line

/** A quantity or a percentage, with the decimals it has: "1 234,5" in Czech, "1234.5" in English. */
export function formatPdfNumber(value: string, language: string, minDecimals = 0): string {
  const number = new Decimal(value);
  const plain = number.toFixed(Math.max(minDecimals, number.decimalPlaces()));
  if (language !== "cz") return plain;
  const [whole, decimals] = plain.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, NBSP);
  return decimals ? `${grouped},${decimals}` : grouped;
}

/** An amount always has two decimals; a unit price stored with more shows them all. */
export const formatPdfMoney = (value: string, language: string) => formatPdfNumber(value, language, 2);

/** `date` is YYYY-MM-DD. Czech: "14. 12. 2026". */
export function formatPdfDate(date: string, language: string): string {
  if (language !== "cz") return date;
  return date.split("-").reverse().map(Number).join(`.${NBSP}`);
}
