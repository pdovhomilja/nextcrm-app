import { Decimal } from "decimal.js";

// Tried in order. The second host serves the same Frankfurter response shape
// (ECB reference rates) and is only asked when the first one fails.
const FX_BASE_URLS = [
  "https://api.frankfurter.app",
  "https://allratestoday.com/api/compat/frankfurter",
];

export async function fetchFxRate(from: string, to: string, on?: Date): Promise<Decimal> {
  if (from === to) return new Decimal(1);
  const date = on ? on.toISOString().slice(0, 10) : "latest";
  let lastError: unknown;
  for (const baseUrl of FX_BASE_URLS) {
    try {
      const res = await fetch(`${baseUrl}/${date}?from=${from}&to=${to}`);
      if (!res.ok) throw new Error(`FX fetch failed: ${res.status}`);
      const json = (await res.json()) as { rates?: Record<string, number> };
      const rate = json.rates?.[to];
      if (rate == null) throw new Error(`FX rate ${from}->${to} not found`);
      return new Decimal(rate);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
