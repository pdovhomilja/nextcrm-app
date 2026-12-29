import { canonicalAccount } from "./nano";
import type { Ctx } from "./settings";

/** The node or the price source failed. The message never quotes the node's URL, which can hold a key. */
export class SourceError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SourceError";
  }
}

const HASH = /^[0-9A-F]{64}$/;

async function rpc<T>(ctx: Ctx, body: Record<string, string>): Promise<T> {
  const url = ctx.secrets.nodeUrl;
  if (!url) throw new SourceError("no Nano node is set");
  let res: Response;
  try {
    res = await ctx.http.fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), timeoutMs: 20_000 });
  } catch (e) {
    throw new SourceError(`the Nano node could not be reached (${body.action})`, { cause: e });
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!res.ok || !data || typeof data !== "object") throw new SourceError(`the Nano node answered ${res.status} to ${body.action}`);
  if ("error" in data && data.error !== undefined) throw new SourceError(`the Nano node refused ${body.action}: ${String(data.error).slice(0, 100)}`);
  return data;
}

/**
 * Sends to the account, by the hash of the send block, with their amount in raw: those not yet received, and those the
 * wallet received among its latest blocks. A wallet that receives by itself takes a send out of `receivable` before the
 * next check, so both are read.
 */
export async function incoming(ctx: Ctx, account: string): Promise<Map<string, bigint>> {
  const found = new Map<string, bigint>();
  const add = (hash: unknown, amount: unknown) => {
    if (typeof hash === "string" && HASH.test(hash.toUpperCase()) && typeof amount === "string" && /^\d{1,40}$/.test(amount)) found.set(hash.toUpperCase(), BigInt(amount));
  };
  const receivable = await rpc<{ blocks?: Record<string, { amount?: string }> | "" }>(ctx, { action: "receivable", account, count: "200", source: "true" });
  if (receivable.blocks && typeof receivable.blocks === "object") for (const [hash, b] of Object.entries(receivable.blocks)) add(hash, b?.amount);
  const history = await rpc<{ history?: { subtype?: string; type?: string; link?: string; amount?: string }[] | "" }>(ctx, { action: "account_history", account, count: "200", raw: "true" });
  if (Array.isArray(history.history)) for (const b of history.history) if (b.subtype === "receive" || b.type === "receive") add(b.link, b.amount);
  return found;
}

export interface SendBlock { amount: bigint; to: string | null; confirmed: boolean; isSend: boolean; at: number | null }

/** A send block as the node knows it. `at` is when the node first saw it, in milliseconds, if it knows. */
export async function sendBlock(ctx: Ctx, hash: string): Promise<SendBlock> {
  const b = await rpc<{ amount?: string; confirmed?: string; subtype?: string; local_timestamp?: string; contents?: { link_as_account?: string } }>(ctx, { action: "block_info", json_block: "true", hash });
  const seconds = Number(b.local_timestamp);
  return {
    amount: typeof b.amount === "string" && /^\d{1,40}$/.test(b.amount) ? BigInt(b.amount) : -BigInt(1),
    to: canonicalAccount(b.contents?.link_as_account),
    confirmed: b.confirmed === "true",
    isSend: b.subtype === "send",
    at: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
  };
}
