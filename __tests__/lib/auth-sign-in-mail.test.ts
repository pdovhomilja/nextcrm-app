type Otp = { sendVerificationOTP: (mail: { email: string; otp: string; type: string }) => Promise<void> };
let otpOptions: Otp;
jest.mock("better-auth", () => ({ betterAuth: (options: unknown) => options }));
jest.mock("better-auth/adapters/prisma", () => ({ prismaAdapter: jest.fn() }));
jest.mock("better-auth/plugins", () => ({
  emailOTP: (options: Otp) => { otpOptions = options; },
  testUtils: jest.fn(),
  admin: jest.fn(),
}));
jest.mock("@/lib/auth-permissions", () => ({}));
jest.mock("@/lib/prisma", () => ({ prismadb: {} }));
jest.mock("@/lib/new-user-notify", () => ({ newUserNotify: jest.fn() }));
const send = jest.fn();
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn(async () => ({ emails: { send } })) }));

import resendHelper from "@/lib/resend";
import "@/lib/auth";

// better-auth logs an error thrown here in full, so nothing may be thrown. The sign-in page always gets the same answer.
describe("sign-in code mail", () => {
  const output: unknown[][] = [];
  beforeEach(() => {
    output.length = 0;
    for (const level of ["log", "warn", "error"] as const)
      jest.spyOn(console, level).mockImplementation((...args) => { output.push(args); });
  });
  afterEach(() => jest.restoreAllMocks());
  const signIn = () => otpOptions.sendVerificationOTP({ email: "a@x.example", otp: "123456", type: "sign-in" });

  it("says nothing when the code went out", async () => {
    send.mockResolvedValue({ data: { id: "m1" }, error: null });
    await signIn();
    expect(output).toEqual([]);
  });

  it.each([
    ["refuses the code", () => send.mockResolvedValue({ data: null, error: { name: "validation_error", statusCode: 403, message: "a@x.example 123456" } }), "validation_error"],
    ["has no usable key", () => (resendHelper as jest.Mock).mockRejectedValueOnce(new Error("bad header re_secret")), "not_configured"],
  ])("resolves and logs only the reason's code when Resend %s", async (_label, arrange, code) => {
    arrange();
    await expect(signIn()).resolves.toBeUndefined();
    expect(output).toEqual([[`[SIGN_IN_CODE] email not sent: ${code}`]]);
  });

  it.each(["email-verification", "forget-password", "change-email"])("mails no %s code, the app only uses sign-in codes", async (type) => {
    send.mockClear();
    await otpOptions.sendVerificationOTP({ email: "a@x.example", otp: "123456", type });
    expect(send).not.toHaveBeenCalled();
  });
});
