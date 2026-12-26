import type { Ctx } from "./settings";

export interface StripeLink { id: string; url: string }
export interface StripeSession {
  id: string;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  payment_link: string | null;
  payment_intent: string | null;
  amount_total: number;
  currency: string;
  metadata: Record<string, string> | null;
}
export interface StripeCharge { id: string; status: "succeeded" | "pending" | "failed"; created: number }
export interface StripeRefund { id: string; payment_intent: string | null; amount: number; currency: string; status: string }
export interface StripeDispute { id: string; payment_intent: string | null; amount: number; currency: string; reason: string }

/** `status` 0: no answer. The message never has Stripe's own text, which can quote a part of the key. */
export class StripeError extends Error {
  constructor(message: string, public readonly status: number, options?: ErrorOptions & { code?: string }) {
    super(message, options);
    this.name = "StripeError";
    this.code = options?.code;
  }
  readonly code?: string;
  /** The account of the key has no such object. */
  get missing() { return this.status === 404 && this.code === "resource_missing"; }
  /** Trying again will not help: a wrong key, a missing permission… */
  get permanent() { return this.status >= 400 && this.status < 500 && this.status !== 409 && this.status !== 429; }
}

export type Stripe = NonNullable<ReturnType<typeof stripeClient>>;

/** Null without a key. */
export function stripeClient(ctx: Ctx) {
  const { apiKey } = ctx.secrets;
  if (!apiKey) return null;

  async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string> = {}, idempotencyKey?: string): Promise<T> {
    const form = new URLSearchParams(params).toString();
    const headers = { Authorization: `Bearer ${apiKey}`, "Stripe-Version": "2026-12-16.endive", "Content-Type": "application/x-www-form-urlencoded", ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }) };
    let res: Response;
    try {
      res = await ctx.http.fetch(`https://api.stripe.com/v1${path}${method === "GET" ? `?${form}` : ""}`, { method, headers, ...(method === "POST" && { body: form }) });
    } catch (cause) {
      throw new StripeError("Stripe could not be reached", 0, { cause });
    }
    const body = await res.json().catch(() => null);
    if (res.ok && body) return body as T;
    const { code, message } = (body?.error ?? {}) as { code?: string; message?: string };
    // Stripe may name the permission the key lacks
    const permission = res.status === 403 ? message?.match(/\b[a-z_]+_(?:read|write)\b/)?.[0] : undefined;
    const detail = permission ? `, the key needs ${permission}` : code ? `, ${code}` : "";
    throw new StripeError(`Stripe answered ${res.status}${detail}`, res.ok ? 0 : res.status, { code });
  }

  return {
    /** Every page of a list. */
    async list<T extends { id: string }>(path: string, params: Record<string, string>): Promise<T[]> {
      const out: T[] = [];
      for (;;) {
        const page = await call<{ data: T[]; has_more: boolean }>("GET", path, { ...params, limit: "100", ...(out.length && { starting_after: out[out.length - 1].id }) });
        out.push(...page.data);
        if (!page.has_more) return out;
      }
    },
    /** False when the account of the key has no such link. Any other error, such as a missing permission, says nothing about that. */
    hasLink: (id: string) => call("GET", `/payment_links/${id}`).then(() => true, (e: StripeError) => {
      if (e.missing) return false;
      throw e;
    }),
    createLink: (params: Record<string, string>, idempotencyKey: string) => call<StripeLink>("POST", "/payment_links", params, idempotencyKey),
    switchOff: (id: string) => call<StripeLink>("POST", `/payment_links/${id}`, { active: "false" }),
  };
}

/** The customer visits of a link, all or only the finished ones. A paid one stays in the list, also after the link was switched off. */
export const sessionsOf = (stripe: Stripe, linkId: string, finished: boolean) =>
  stripe.list<StripeSession>("/checkout/sessions", { payment_link: linkId, ...(finished && { status: "complete" }) });
