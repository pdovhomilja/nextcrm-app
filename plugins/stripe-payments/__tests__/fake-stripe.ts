import { randomBytes } from "node:crypto";

type Row = Record<string, any> & { id: string };
type Answer = { status: number; body: unknown };

const id = (prefix: string) => `${prefix}_${randomBytes(8).toString("hex")}`;
/** Made up at run time, so no key is written into the repository. */
export const testKey = (mode: "test" | "live" = "test") => `rk_${mode}_${randomBytes(12).toString("hex")}`;

/** The part of the Stripe API the plugin uses, in memory: what it takes, refuses and answers, page by page. */
export class FakeStripe {
  links: Row[] = [];
  sessions: Row[] = [];
  charges: Row[] = [];
  refunds: Row[] = [];
  disputes: Row[] = [];
  /** "METHOD path" and the parameters of each request */
  requests: { call: string; params: Record<string, string> }[] = [];
  /** Answers instead of the API, for a test of an error; throw for a lost connection */
  fail: ((call: string, params: Record<string, string>) => Answer | void) | null = null;
  /** The answer was sent and got lost on the way */
  loseAnswer = false;
  /** Stripe does not say how it lists the sessions of a link of another account, so both are possible */
  foreignList: "error" | "empty" = "error";
  private saved = new Map<string, { request: string; answer: Answer }>();
  now = () => Math.floor(Date.now() / 1000);

  constructor(private key: string) {}

  calls = (call: string) => this.requests.filter((r) => r.call.startsWith(call));

  handle(method: string, url: URL, headers: Headers, body: string): Answer {
    const params = Object.fromEntries(method === "GET" ? url.searchParams : new URLSearchParams(body));
    const path = url.pathname.replace(/^\/v1/, "");
    this.requests.push({ call: `${method} ${path}`, params });
    const failed = this.fail?.(`${method} ${path}`, params);
    if (failed && failed.status !== 500) return failed;
    if (headers.get("authorization") !== `Bearer ${this.key}`) return error(401, "api_key_invalid", `Invalid API Key provided: ${headers.get("authorization")}`);
    if (method === "GET") {
      const link = path.match(/^\/payment_links\/(.+)$/)?.[1];
      return failed || (link ? this.link(link) : this.list(path, params));
    }
    // Saved per key once the request was executed, errors 500 included
    const idempotencyKey = headers.get("idempotency-key");
    const saved = idempotencyKey ? this.saved.get(idempotencyKey) : undefined;
    const request = `${path}?${body}`;
    if (saved && saved.request !== request) return { status: 400, body: { error: { type: "idempotency_error", message: "Keys for idempotent requests can only be used with the same parameters" } } };
    const answer = saved?.answer ?? (failed || this.execute(path, params));
    if (idempotencyKey && (answer.status < 400 || answer.status === 500)) this.saved.set(idempotencyKey, { request, answer: structuredClone(answer) });
    if (this.loseAnswer) { this.loseAnswer = false; throw new Error("socket hang up"); }
    return answer;
  }

  private link(id: string): Answer {
    const link = this.links.find((l) => l.id === id);
    return link ? { status: 200, body: link } : error(404, "resource_missing", "No such payment link");
  }

  private execute(path: string, params: Record<string, string>): Answer {
    if (path === "/payment_links") return this.createLink(params);
    const link = this.links.find((l) => path === `/payment_links/${l.id}`);
    if (!link) return error(404, "resource_missing", "No such payment link");
    if ("active" in params) link.active = params.active === "true";
    return { status: 200, body: link };
  }

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const { status, body } = this.handle(init.method ?? "GET", new URL(url), new Headers(init.headers), String(init.body ?? ""));
    return new Response(JSON.stringify(body), { status });
  };

  private createLink(p: Record<string, string>): Answer {
    const price = "line_items[0][price_data]";
    if (!/^[1-9]\d*$/.test(p[`${price}[unit_amount]`] ?? "")) return error(400, "parameter_invalid_integer", "Invalid integer");
    if (!/^[a-z]{3}$/.test(p[`${price}[currency]`] ?? "")) return error(400, "parameter_invalid", "Invalid currency");
    if (p["line_items[0][quantity]"] !== "1" || !p[`${price}[product_data][name]`]) return error(400, "parameter_missing", "Missing parameter");
    const link = {
      id: id("plink"), active: true, amount: Number(p[`${price}[unit_amount]`]), currency: p[`${price}[currency]`],
      name: p[`${price}[product_data][name]`],
      limit: Number(p["restrictions[completed_sessions][limit]"] ?? Infinity),
      metadata: Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v])),
      url: "",
    };
    link.url = `https://buy.stripe.com/test_${link.id.slice(6)}`;
    this.links.push(link);
    return { status: 200, body: link };
  }

  private list(path: string, p: Record<string, string>): Answer {
    const table = ({ "/checkout/sessions": this.sessions, "/charges": this.charges, "/refunds": this.refunds, "/disputes": this.disputes } as Record<string, Row[]>)[path];
    if (!table) return error(404, "resource_missing", "Unrecognized request URL");
    if (path === "/checkout/sessions" && !this.links.some((l) => l.id === p.payment_link))
      return this.foreignList === "error" ? error(404, "resource_missing", "No such payment link") : { status: 200, body: { object: "list", data: [], has_more: false } };
    if (/refunds|disputes/.test(path) && p.payment_intent && !this.charges.some((c) => c.payment_intent === p.payment_intent)) return error(404, "resource_missing", "No such payment_intent");
    const rows = table.filter((r) =>
      (!p.payment_link || r.payment_link === p.payment_link) && (!p.status || r.status === p.status) && (!p.payment_intent || r.payment_intent === p.payment_intent)
      && (!p["created[gte]"] || r.created >= Number(p["created[gte]"]))).reverse(); // newest first
    const start = p.starting_after ? rows.findIndex((r) => r.id === p.starting_after) + 1 : 0;
    const limit = Number(p.limit ?? 10);
    return { status: 200, body: { object: "list", data: rows.slice(start, start + limit), has_more: rows.length > start + limit } };
  }

  /** The customer opens the link: a page to pay on, for 24 hours. */
  open(link = this.links[this.links.length - 1]) {
    if (!link.active) throw new Error("This link is no longer active");
    const session: Row = {
      id: id("cs_test"), status: "open", payment_status: "unpaid", payment_link: link.id, payment_intent: null,
      amount_total: link.amount, currency: link.currency, metadata: { ...link.metadata }, created: this.now(),
    };
    this.sessions.push(session);
    return session;
  }

  /** The customer pays on the page he opened. */
  pay(session: Row = this.open()) {
    Object.assign(session, { status: "complete", payment_status: "paid", payment_intent: id("pi") });
    this.charges.push(
      { id: id("ch"), status: "failed", payment_intent: session.payment_intent, created: this.now() - 60 },
      { id: id("ch"), status: "succeeded", payment_intent: session.payment_intent, created: this.now() },
    );
    const link = this.links.find((l) => l.id === session.payment_link)!;
    if (this.sessions.filter((s) => s.payment_link === link.id && s.status === "complete").length >= link.limit) link.active = false;
    return session;
  }

  refund(session: Row, amount = session.amount_total as number) {
    this.refunds.push({ id: id("re"), payment_intent: session.payment_intent, amount, currency: session.currency, status: "succeeded", created: this.now() });
  }
  dispute(session: Row) {
    this.disputes.push({ id: id("du"), payment_intent: session.payment_intent, amount: session.amount_total, currency: session.currency, reason: "fraudulent", created: this.now() });
  }
}

export const error = (status: number, code: string, message: string): Answer => ({ status, body: { error: { type: "invalid_request_error", code, message } } });
