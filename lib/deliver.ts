import { randomUUID } from "node:crypto";
import type { CreateEmailOptions, Resend } from "resend";
import resendHelper from "@/lib/resend";

const RETRY_DELAY_MS = 1000;
const TRY_LIMIT_MS = 10_000;

/**
 * `reason` is "not_configured", "send_failed" or the name of Resend's error. `refused` is true only when the mail
 * certainly did not go out and sending it again soon gets the same answer: nothing is configured, or Resend refused
 * it with a 4xx other than a timeout (408), a rate limit or a concurrent request with the same key. Otherwise, such
 * as with no answer or a 5xx, the mail may be out or may go through on another try.
 */
export type Delivery = { sent: true } | { sent: false; reason: string; refused: boolean };

/**
 * Sends one email through Resend and never throws. Resend answers a refused message with { error } instead of
 * throwing, so a bare `emails.send` looks successful. The error's text can hold addresses or quote a malformed
 * API key, so only the short reason is logged or returned.
 *
 * Pass `resend` to read the key once for many emails, and `idempotencyKey` when a later run may send the same email
 * again. Resend keeps a key for 24 hours. We assume that it keeps none for a request it refused, so that a refused
 * email can be retried with the same key: its docs do not say so for a plain send.
 */
export async function deliver(
  tag: string,
  mail: CreateEmailOptions,
  options: { resend?: Resend; idempotencyKey?: string } = {},
): Promise<Delivery> {
  const resend = options.resend ?? (await resendHelper().catch(() => null));
  const result: Delivery = resend
    ? await trySend(tag, resend, mail, options.idempotencyKey ?? randomUUID())
    : { sent: false, reason: "not_configured", refused: true };
  if (!result.sent) console.error(`[${tag}] email not sent: ${result.reason}`);
  return result;
}

async function trySend(
  tag: string,
  resend: Resend,
  mail: CreateEmailOptions,
  idempotencyKey: string,
): Promise<Delivery> {
  // The SDK hands `signal` to fetch, but its types leave it out. A cut-off try comes back as "no answer".
  const request = () => {
    const options = { idempotencyKey, signal: AbortSignal.timeout(TRY_LIMIT_MS) };
    return resend.emails.send(mail, options);
  };
  try {
    let { data, error } = await request();
    // No status code: no answer arrived, so the mail may be out. The same key keeps Resend from sending it twice.
    if (!data && (error?.statusCode === null || error?.name === "rate_limit_exceeded")) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      ({ data, error } = await request());
    }
    if (data) return { sent: true };
    // The key was used with another body, such as a report built again. By the assumption above, that mail went out.
    if (error?.name === "invalid_idempotent_request") {
      console.warn(`[${tag}] email counted as sent: Resend already has an email with this key`);
      return { sent: true };
    }
    return { sent: false, reason: error?.name || "send_failed", refused: isRefusal(error) };
  } catch {
    return { sent: false, reason: "send_failed", refused: false };
  }
}

/** Resend answered and said no, for a reason that another try in a few minutes does not change. */
function isRefusal(error: { name?: string; statusCode?: number | null } | null): boolean {
  const status = error?.statusCode;
  return (
    typeof status === "number" && status >= 400 && status < 500 && status !== 408 &&
    error?.name !== "rate_limit_exceeded" && error?.name !== "concurrent_idempotent_requests"
  );
}
