jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
  },
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn() }));
jest.mock("@/emails/InviteUser", () => ({ __esModule: true, default: jest.fn(() => null) }));
const send = jest.fn();
jest.mock("@/lib/resend", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ emails: { send } })),
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { writeAuditLog } from "@/lib/audit-log";
import resendHelper from "@/lib/resend";
import { inviteUser } from "../invite-user";

const gs = getSession as jest.MockedFunction<typeof getSession>;
const fu = prismadb.users.findUnique as jest.MockedFunction<typeof prismadb.users.findUnique>;
const ff = prismadb.users.findFirst as jest.MockedFunction<typeof prismadb.users.findFirst>;
const create = prismadb.users.create as jest.MockedFunction<typeof prismadb.users.create>;

const input = { name: "New User", email: "new@example.com", language: "en" };

// requireRole reads the actor, then the action reads the inviter's name.
function asAdmin() {
  gs.mockResolvedValue({ user: { id: "a" } } as any);
  fu.mockResolvedValueOnce({ id: "a", role: "admin" } as any);
  fu.mockResolvedValueOnce({ name: "Admin" } as any);
}

beforeEach(() => {
  jest.clearAllMocks();
  send.mockResolvedValue({ data: { id: "m1" }, error: null });
});

describe("inviteUser", () => {
  it("writes the subject in the invited user's language, English as before", async () => {
    process.env.NEXT_PUBLIC_APP_NAME = "NextCRM";
    for (const [language, subject] of [
      ["en", "You have been invited to NextCRM"],
      ["de", "Sie wurden zu NextCRM eingeladen"],
      ["cz", "Byl(a) jste pozván(a) do NextCRM"],
    ]) {
      asAdmin();
      ff.mockResolvedValue(null);
      create.mockResolvedValue({ id: "new-1", name: "New User", email: "new@example.com" } as any);
      await inviteUser({ ...input, language });
      expect(send.mock.lastCall?.[0].subject).toBe(subject);
    }
  });

  it("returns Forbidden when not admin, and writes no audit row", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "user" } as any);
    const res = await inviteUser(input);
    expect(res).toEqual({ error: "forbidden" });
    expect(create).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });

  it("records the invite as a created audit row naming the inviting admin", async () => {
    asAdmin();
    ff.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-1", name: "New User", email: "new@example.com" } as any);

    const res = await inviteUser(input);
    expect(res).toEqual({ data: expect.objectContaining({ id: "new-1" }) });
    expect(writeAuditLog).toHaveBeenCalledTimes(1);
    expect(writeAuditLog).toHaveBeenCalledWith({
      entityType: "user",
      entityId: "new-1",
      action: "created",
      changes: [{ field: "invitedBy", old: null, new: "a" }],
      userId: "a",
    });
  });

  it("keeps the audit row when the invite email fails, since the user exists", async () => {
    asAdmin();
    ff.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-1", name: "New User", email: "new@example.com" } as any);
    send.mockRejectedValueOnce(new Error("resend down"));

    const res = await inviteUser(input);
    expect(res).toEqual({ error: "notDelivered" });
    expect(writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "user", entityId: "new-1", action: "created", userId: "a" })
    );
  });

  it("says the invitation was not delivered when Resend refuses it; the user stays", async () => {
    asAdmin();
    ff.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-1", name: "New User", email: "new@example.com" } as any);
    send.mockResolvedValue({ data: null, error: { name: "validation_error", statusCode: 403, message: "domain not verified" } });
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const res = await inviteUser(input);
    expect(res).toEqual({ error: "notDelivered" });
    expect(writeAuditLog).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("[INVITE_USER] email not sent: validation_error");
    log.mockRestore();
  });

  it("answers with a fixed message when the mail client cannot be created", async () => {
    asAdmin();
    (resendHelper as jest.Mock).mockRejectedValueOnce(new Error("raw mail error"));
    const log = jest.spyOn(console, "log").mockImplementation(() => {});

    const res = await inviteUser(input);
    expect(res).toEqual({ error: "notConfigured" });
    expect(create).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("writes no audit row when the user already exists", async () => {
    asAdmin();
    ff.mockResolvedValue({ id: "old" } as any);

    const res = await inviteUser(input);
    expect(res).toEqual({ error: "exists" });
    expect(create).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });
});
