// https://docs.stripe.com/currencies#zero-decimal and #special-cases, read 2026-12-26

/** Stripe takes these in whole units: 500 is 500 JPY. UGX is on Stripe's list too, but see WHOLE. */
const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
/** Stripe takes these with two decimals that must be 00: 500 is 5 ISK. */
const WHOLE = new Set(["ISK", "UGX"]);
/** Not among the currencies Stripe lists. Sent with two decimals, a tenth would be charged. */
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

/** "1210.00" in the unit Stripe counts in. Null: Stripe cannot charge this amount in this currency. */
export function toMinor(amount: string, currency: string): string | null {
  const [units, cents] = amount.split(".");
  if (THREE_DECIMAL.has(currency)) return null;
  if ((ZERO_DECIMAL.has(currency) || WHOLE.has(currency)) && cents !== "00") return null;
  return ZERO_DECIMAL.has(currency) ? units : (units + cents).replace(/^0+(?=\d)/, "");
}

/** An amount from Stripe as NextCRM writes it, with two decimals. */
export function fromMinor(minor: number, currency: string): string {
  if (ZERO_DECIMAL.has(currency)) return `${minor}.00`;
  const digits = String(minor).padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
