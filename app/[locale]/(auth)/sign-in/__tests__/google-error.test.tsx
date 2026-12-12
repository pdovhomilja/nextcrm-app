// No DOM test environment in this repo: call the component directly and click the button it returns.
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (init: unknown) => [init, jest.fn()],
}));
jest.mock("next-intl", () => ({ useTranslations: () => Object.assign((k: string) => k, { rich: (k: string) => k }) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const social = jest.fn();
jest.mock("@/lib/auth-client", () => ({
  authClient: { signIn: { social: (...args: unknown[]) => social(...args) } },
}));
jest.mock("@/components/ui/input-otp", () => ({ InputOTP: () => null, InputOTPGroup: () => null, InputOTPSlot: () => null }));

import React, { type ReactElement } from "react";
import { toast } from "sonner";
import { LoginComponent } from "../components/LoginComponent";

// Jest compiles JSX in classic mode, so the component file needs React in scope.
(global as unknown as { React: typeof React }).React = React;

type El = ReactElement<{ children?: unknown; onClick?: () => Promise<void> }>;
const firstButton = (node: unknown): El | undefined => {
  if (Array.isArray(node)) return node.map(firstButton).find(Boolean);
  if (!node || typeof node !== "object" || !("props" in node)) return undefined;
  const el = node as El;
  return el.props.onClick ? el : firstButton(el.props.children);
};
const clickGoogle = () => firstButton(LoginComponent())!.props.onClick!();

beforeEach(() => jest.clearAllMocks());

describe("Continue with Google", () => {
  it("tells the user when Better Auth answers with an error", async () => {
    social.mockResolvedValue({ data: null, error: { status: 404, code: "PROVIDER_NOT_FOUND" } });
    await clickGoogle();
    expect(social).toHaveBeenCalledWith({ provider: "google", callbackURL: "/" });
    expect(toast.error).toHaveBeenCalledWith("errors.google");
  });

  it("stays quiet when the sign-in starts", async () => {
    social.mockResolvedValue({ data: { url: "https://accounts.google.com" }, error: null });
    await clickGoogle();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
