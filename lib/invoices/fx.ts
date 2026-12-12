import { Decimal } from "decimal.js";

export async function fetchFxRate(from: string, to: string, on?: Date): Promise<Decimal> {
  if (from === to) return new Decimal(1);
  const date = on ? on.toISOString().slice(0, 10) : "latest";
  const url = `https://api.frankfurter.dev/v1/${date}?base=${from}&symbols=${to}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`FX fetch failed: ${res.status}`);
  const json = (await res.json()) as { base?: string; rates?: Record<string, unknown> };
  const rate = json.rates?.[to];
  if (json.base !== from || typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    throw new Error(`FX rate ${from}->${to} missing or invalid`);
  }
  return new Decimal(rate);
}
