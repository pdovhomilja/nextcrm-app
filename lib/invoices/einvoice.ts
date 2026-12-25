/** What EN 16931 needs on an invoice line beside its amounts: a unit code, and a VAT category with its exemption reason. */

/** The units on offer: a short list of UN/ECE Recommendation 20. */
export const UNIT_CODES = [
  "C62", "H87", "HUR", "DAY", "MON", "ANN", "LS", "KGM", "TNE", "LTR", "MTR", "KMT", "MTK", "MTQ", "KWH",
] as const;
export type UnitCode = (typeof UNIT_CODES)[number];
/** The select of the product forms cannot hold an empty value; sent as null. */
export const NO_UNIT_CODE = "none";

/** UNCL 5305, without the taxes of the Canary Islands (L) and of Ceuta and Melilla (M). */
export const VAT_CATEGORIES = ["S", "Z", "E", "AE", "K", "G", "O"] as const;
export type VatCategory = (typeof VAT_CATEGORIES)[number];

/** EN 16931 asks for an exemption reason with these categories, and allows none with the others. */
export const needsExemptionReason = (category: string) => ["E", "AE", "K", "G", "O"].includes(category);

/** A code of the VATEX list, such as VATEX-EU-132-1B. The list grows, so only the form is checked. */
export const VATEX_CODE = /^VATEX(-[A-Z0-9]+)+$/;

export interface VatTreatment {
  vatCategory: string | null;
  exemptionReason: string | null;
  vatexCode: string | null;
}

/** The VAT treatment of a draft line: its own if the user chose one, else the one of its tax rate. Never a mix. */
export function vatTreatment(line: VatTreatment & { taxRate: VatTreatment | null }): VatTreatment {
  const { vatCategory, exemptionReason, vatexCode } = line.vatCategory ? line : (line.taxRate ?? line);
  return { vatCategory, exemptionReason, vatexCode };
}

/** What is wrong between the VAT category of a line, its rate, and its exemption reason. Nothing without a category. */
export function vatProblem(line: VatTreatment, rate: { toString(): string }): "LINE_RATE" | "LINE_REASON" | null {
  if (!line.vatCategory) return null;
  if ((line.vatCategory === "S") !== Number(rate) > 0) return "LINE_RATE";
  const missing = needsExemptionReason(line.vatCategory) && !line.exemptionReason?.trim() && !line.vatexCode;
  return missing ? "LINE_REASON" : null;
}

type EInvoiceFields = VatTreatment & { unitCode: string | null };

/** The fields of a line as they are stored. */
export function einvoiceFields(line: { [K in keyof EInvoiceFields]?: string | null }): EInvoiceFields {
  return {
    unitCode: line.unitCode || null,
    vatCategory: line.vatCategory || null,
    exemptionReason: line.exemptionReason?.trim() || null,
    vatexCode: line.vatexCode || null,
  };
}

/** The same as text for a form. Without a line: those of a new one. */
export const einvoiceInputs = (line?: VatTreatment & { unitCode?: string | null }) => ({
  unitCode: line?.unitCode ?? "",
  vatCategory: line?.vatCategory ?? "",
  exemptionReason: line?.exemptionReason ?? "",
  vatexCode: line?.vatexCode ?? "",
});
