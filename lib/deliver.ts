import { randomUUID } from "node:crypto";
import type { CreateEmailOptions } from "resend";
import resendHelper from "@/lib/resend";

const RETRY_DELAY_MS = 1000;

/**
 * Sends one email through Resend and never throws. Returns null when Resend took it, otherwise a short code:
 * "not_configured", "send_failed" or the name of Resend's error. Resend answers a refused message with { error }
 * instead of throwing, so a bare `emails.send` looks successful. The error's text can hold addresses or quote a
 * malformed API key, so only the code is logged or returned.
 */
export async function deliver(tag: string, mail: CreateEmailOptions): Promise<string | null> {
  const failure = await trySend(mail);
  if (failure) console.error(`[${tag}] email not sent: ${failure}`);
  return failure;
}

async function trySend(mail: CreateEmailOptions): Promise<string | null> {
  const resend = await resendHelper().catch(() => null);
  if (!resend) return "not_configured";
  try {
    const idempotencyKey = randomUUID();
    const first = await resend.emails.send(mail, { idempotencyKey });
    if (!first.error) return null;
    // No status code: no answer arrived, so the mail may be out. The same key keeps Resend from sending it twice.
    const noAnswer = first.error.statusCode === null;
    if (!noAnswer && first.error.name !== "rate_limit_exceeded") return first.error.name;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    const second = await resend.emails.send(mail, { idempotencyKey: noAnswer ? idempotencyKey : randomUUID() });
    return second.error?.name ?? null;
  } catch {
    return "send_failed";
  }
}
