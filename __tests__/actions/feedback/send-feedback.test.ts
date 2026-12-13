jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: { users: { findMany: jest.fn() } },
}));
const mockSend = jest.fn();
jest.mock("@/lib/resend", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ emails: { send: mockSend } })),
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import resendHelper from "@/lib/resend";
import { sendFeedback } from "@/actions/feedback/send-feedback";

const mockGetSession = getSession as jest.Mock;
const mockFindMany = prismadb.users.findMany as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockGetSession.mockResolvedValue({ user: { id: "u1" } });
  mockSend.mockResolvedValue({ data: { id: "mail-1" }, error: null });
});

describe("sendFeedback recipients", () => {
  it("sends to the active admins of the instance", async () => {
    mockFindMany.mockResolvedValue([
      { email: "admin1@example.com" },
      { email: "admin2@example.com" },
    ]);

    const result = await sendFeedback({ feedback: "Great app" });

    expect(result).toEqual({ success: true });
    expect(mockFindMany).toHaveBeenCalledWith({
      where: { role: "admin", userStatus: "ACTIVE" },
      select: { email: true },
    });
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["admin1@example.com", "admin2@example.com"],
        text: "Great app",
      }),
      expect.anything()
    );
  });

  it("sends nothing when the instance has no active admin", async () => {
    mockFindMany.mockResolvedValue([]);

    const result = await sendFeedback({ feedback: "Hello" });

    expect(result).toEqual({ error: "noAdmin" });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated callers without querying admins", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await sendFeedback({ feedback: "Hello" });

    expect(result).toEqual({ error: "unauthorized" });
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("answers with a code, never with the text of the mail service's error", async () => {
    mockFindMany.mockResolvedValue([{ email: "admin1@example.com" }]);
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    (resendHelper as jest.Mock).mockRejectedValueOnce(new Error("raw key error"));
    expect(await sendFeedback({ feedback: "Hello" })).toEqual({ error: "notConfigured" });

    mockSend.mockRejectedValueOnce(new Error("raw send error"));
    expect(await sendFeedback({ feedback: "Hello" })).toEqual({ error: "failed" });

    // Resend answers a refused message with { error }; it does not throw.
    mockSend.mockResolvedValueOnce({ data: null, error: { name: "validation_error", statusCode: 403, message: "raw text" } });
    expect(await sendFeedback({ feedback: "Hello" })).toEqual({ error: "failed" });

    expect(log.mock.calls).toEqual([
      ["[FEEDBACK_SEND] email not sent: not_configured"],
      ["[FEEDBACK_SEND] email not sent: send_failed"],
      ["[FEEDBACK_SEND] email not sent: validation_error"],
    ]);
    log.mockRestore();
  });
});
