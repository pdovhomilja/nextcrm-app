import { SourceError } from "./node";
import type { Ctx } from "./settings";

/** The public price API of CoinGecko, which needs no key for this. */
export const PRICE_URL = "https://api.coingecko.com/api/v3/simple/price";

/** The price of one XNO in the invoice's currency, as a decimal string. Null when the source has no price in it. */
export async function priceOf(ctx: Ctx, currency: string): Promise<string | null> {
  const code = currency.toLowerCase();
  if (!/^[a-z]{3}$/.test(code)) return null;
  let res: Response;
  try {
    res = await ctx.http.fetch(`${PRICE_URL}?ids=nano&vs_currencies=${code}&precision=full`, { headers: { Accept: "application/json" }, timeoutMs: 15_000 });
  } catch (e) {
    throw new SourceError("the price source could not be reached", { cause: e });
  }
  if (!res.ok) throw new SourceError(`the price source answered ${res.status}`);
  const data = (await res.json().catch(() => null)) as { nano?: Record<string, unknown> } | null;
  const price = data?.nano?.[code];
  if (price === undefined) return null;
  // JSON gives a number; one written with an exponent is far from any real price
  const text = typeof price === "number" && price > 0 ? String(price) : "";
  if (!/^\d+(\.\d+)?$/.test(text)) throw new SourceError(`the price source gave an unusable price for ${currency}`);
  return text;
}
