const KEY_BY_CODE = new Map([
  ["INVALID_EMAIL", "invalidEmail"],
  ["INVALID_OTP", "invalidCode"],
  ["OTP_EXPIRED", "codeExpired"],
  ["TOO_MANY_ATTEMPTS", "tooManyAttempts"],
  ["BANNED_USER", "banned"],
]);

/** The `AuthPages.errors` key for an error from Better Auth, which answers in English only. */
export function authErrorKey(
  error: { code?: string; status: number },
  fallback: "sendFailed" | "codeRejected",
): string {
  // The rate limiter sends no code.
  if (error.status === 429) return "tooManyRequests";
  return KEY_BY_CODE.get(error.code ?? "") ?? fallback;
}
