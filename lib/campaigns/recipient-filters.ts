// "skipped": withheld when it was due (recipient archived or opted out), never mailed.
// Not "unknown": the provider was asked and gave no answer, so it may have been mailed.
export const SENDABLE_STATUSES = ["queued", "failed", "skipped"];

// First check in campaign send-step, on the send and its own target. The last
// one before Resend is isWithheld, which also looks at the address and the lists.
// Returns a skip reason, or null when the send may proceed.
export function sendStepSkipReason(sendRecord: {
  status: string;
  unsubscribed_at: Date | string | null;
  target?: { do_not_email: boolean } | null;
}): string | null {
  // Only SENDABLE_STATUSES may go out: not sent yet, did not go out, or withheld; a resume
  // fans out every send again, so anything else would be a duplicate, including
  // sending (claimed by another run, mail in flight).
  if (!SENDABLE_STATUSES.includes(sendRecord.status)) {
    return `already ${sendRecord.status}`;
  }
  if (sendRecord.unsubscribed_at) return "recipient unsubscribed";
  if (sendRecord.target?.do_not_email) return "recipient globally suppressed";
  return null;
}
