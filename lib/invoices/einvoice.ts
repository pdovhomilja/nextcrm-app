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

// The VATEX code list of the EN 16931 validation rules 1.3.17 (BR-CL-22), without the "VATEX-" of each code
const VATEX_CODES = (
  "EU-79-C EU-132 EU-132-1A EU-132-1B EU-132-1C EU-132-1D EU-132-1E EU-132-1F EU-132-1G EU-132-1H EU-132-1I " +
  "EU-132-1J EU-132-1K EU-132-1L EU-132-1M EU-132-1N EU-132-1O EU-132-1P EU-132-1Q EU-135-1 EU-143 EU-143-1A " +
  "EU-143-1B EU-143-1C EU-143-1D EU-143-1E EU-143-1F EU-143-1FA EU-143-1G EU-143-1H EU-143-1I EU-143-1J EU-143-1K " +
  "EU-143-1L EU-144 EU-146-1E EU-159 EU-309 EU-148 EU-148-A EU-148-B EU-148-C EU-148-D EU-148-E EU-148-F EU-148-G " +
  "EU-151 EU-151-1A EU-151-1AA EU-151-1B EU-151-1C EU-151-1D EU-151-1E EU-G EU-O EU-IC EU-AE EU-D EU-F EU-I EU-J " +
  "FR-FRANCHISE FR-CNWVAT EU-153 FR-CGI261-1 FR-CGI261-2 FR-CGI261-3 FR-CGI261-4 FR-CGI261-5 FR-CGI261-7 " +
  "FR-CGI261-8 FR-CGI261A FR-CGI261B FR-CGI261C-1 FR-CGI261C-2 FR-CGI261C-3 FR-CGI261D-1 FR-CGI261D-1BIS " +
  "FR-CGI261D-2 FR-CGI261D-3 FR-CGI261D-4 FR-CGI261E-1 FR-CGI261E-2 FR-CGI277A FR-CGI275 FR-298SEXDECIESA FR-CGI295 " +
  "FR-AE ES-N1 ES-N2 ES-IVA20 ES-IVA21 ES-IVA22 ES-IVA23 ES-IVA25 ES-IVA140BIS ES-OTROS ES-IGIC1TR ES-IGIC11 " +
  "ES-IGIC12 ES-IGIC13 ES-IGIC25 ES-IGIC47 ES-IGIC90 ES-IPSI7 ES-IPSI8"
).split(" ");
/** A code of that list, such as VATEX-EU-132-1B. An issued invoice cannot be edited, so a typo must not get there. */
export const VATEX_CODE = new RegExp(`^VATEX-(${VATEX_CODES.join("|")})$`);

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
