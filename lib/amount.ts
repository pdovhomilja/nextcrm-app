import { z } from "zod";

/**
 * An amount as people write it, as a plain decimal string ("1250.00"): "1250,00", "1.250,00", "1,250.00" and
 * "1 250,00" are the same price. Null when it is not a number or can be read two ways: "1,250" and "1.250" are
 * 1250 in one country and 1.25 in another, so the user has to say which. An empty field stays "".
 */
export function normalizeAmount(text: string): string | null {
  // Spaces (also the no-break ones spreadsheets write) and apostrophes only ever separate thousands.
  const typed = text.trim().replace(/%$/, "").trimEnd(); // not /\s*%$/: it takes seconds on a long run of spaces
  if (/[.,]\d*[\s'’]/.test(typed)) return null; // "1.250 000"
  const s = typed.replace(/(?<=\d)[\s'’](?=\d{3}(?!\d))/g, "");
  if (s === "") return text.trim() === "" ? "" : null;
  if (/^-?[1-9]\d{0,2}[.,]\d{3}$/.test(s)) return null;
  if (/^-?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return s.replace(",", ".");
  // Thousands separators: with decimals after the other sign, or two and more of them.
  if (/^-?\d{1,3}((,\d{3})+\.\d*|(\.\d{3})+,\d*|(,\d{3}){2,}|(\.\d{3}){2,})$/.test(s)) {
    const thousands = s[s.search(/[.,]/)];
    return s.replaceAll(thousands, "").replace(",", ".");
  }
  return null;
}

/** A price, discount or tax rate typed into a text field: refused when it is unclear, else the plain decimal string. */
export const amountText = z.string().transform((text, ctx) => {
  const amount = normalizeAmount(text);
  if (amount !== null) return amount;
  ctx.addIssue({ code: "custom", params: { check: "amount" } });
  return z.NEVER;
});
