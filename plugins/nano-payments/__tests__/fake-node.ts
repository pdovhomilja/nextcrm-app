/** A Nano node's RPC and the price source, as far as the plugin uses them. */
export class FakeNode {
  /** Send blocks by hash. */
  blocks = new Map<string, { amount: string; to: string; confirmed: boolean; subtype: string; at: number }>();
  /** Hashes of sends not yet received, and of sends received (with the receive in the account's history). */
  receivable = new Set<string>();
  received = new Set<string>();
  prices: Record<string, number> = { eur: 0.8, usd: 0.9, czk: 20 };
  down = false;
  calls: string[] = [];

  /** A send of `raw` to `to`, seen by the node at `at` (ms). */
  send(hash: string, raw: bigint, to: string, { at = Date.now(), confirmed = true, received = false, subtype = "send" } = {}) {
    this.blocks.set(hash, { amount: raw.toString(), to, confirmed, subtype, at });
    (received ? this.received : this.receivable).add(hash);
  }

  /** The wallet received it. */
  pocket(hash: string) {
    this.receivable.delete(hash);
    this.received.add(hash);
  }

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (url.startsWith("https://api.coingecko.com/")) {
      this.calls.push("price");
      if (this.down) return new Response("down", { status: 503 });
      const code = new URL(url).searchParams.get("vs_currencies")!;
      return Response.json({ nano: code in this.prices ? { [code]: this.prices[code] } : {} });
    }
    const body = JSON.parse(String(init?.body));
    this.calls.push(body.action);
    if (this.down) return new Response("bad gateway", { status: 502 });
    switch (body.action) {
      case "receivable": {
        const mine = Array.from(this.receivable).filter((h) => this.blocks.get(h)!.to === body.account);
        return Response.json({ blocks: mine.length ? Object.fromEntries(mine.map((h) => [h, { amount: this.blocks.get(h)!.amount, source: "nano_1source" }])) : "" });
      }
      case "account_history": {
        const mine = Array.from(this.received).filter((h) => this.blocks.get(h)!.to === body.account);
        return Response.json({ account: body.account, history: mine.length ? mine.map((h, i) => ({ type: "state", subtype: "receive", hash: `R${i}`.padEnd(64, "0"), link: h, amount: this.blocks.get(h)!.amount })) : "" });
      }
      case "block_info": {
        const b = this.blocks.get(body.hash);
        if (!b) return Response.json({ error: "Block not found" });
        return Response.json({
          amount: b.amount, confirmed: String(b.confirmed), subtype: b.subtype, local_timestamp: String(Math.floor(b.at / 1000)),
          contents: { type: "state", link_as_account: b.to },
        });
      }
      default:
        return Response.json({ error: "Unknown command" });
    }
  };
}

/** 64 hex digits from a small number. */
export const hash = (n: number) => n.toString(16).toUpperCase().padStart(64, "0");
