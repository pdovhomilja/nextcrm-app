import en from "@/locales/en.json";
import { authErrorKey } from "../auth-error-key";

const errors: Record<string, string> = en.AuthPages.errors;

describe("authErrorKey", () => {
  // The codes and texts Better Auth answers with on the sign-in page.
  it.each([
    ["INVALID_EMAIL", 400, "Invalid email"],
    ["INVALID_OTP", 400, "Invalid OTP"],
    ["OTP_EXPIRED", 400, "OTP expired"],
    ["TOO_MANY_ATTEMPTS", 403, "Too many attempts"],
    [undefined, 429, "Too many requests. Please try again later."],
  ])("%s (%i) has its own message", (code, status, text) => {
    expect(errors[authErrorKey({ code, status }, "sendFailed")]).toBe(text);
  });

  it("uses the fallback for a code it does not know", () => {
    expect(authErrorKey({ code: "FAILED_TO_CREATE_USER", status: 500 }, "codeRejected")).toBe("codeRejected");
    expect(authErrorKey({ code: "constructor", status: 400 }, "sendFailed")).toBe("sendFailed");
    expect(authErrorKey({ status: 500 }, "sendFailed")).toBe("sendFailed");
  });
});
