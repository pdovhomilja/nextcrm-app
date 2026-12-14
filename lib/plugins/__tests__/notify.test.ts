const findMany = jest.fn();
const send = jest.fn();
const writePluginLog = jest.fn();
jest.mock("@/lib/prisma-base", () => ({ prismaBase: { users: { findMany: (...a: unknown[]) => findMany(...a) } } }));
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn(async () => ({ emails: { send } })) }));
jest.mock("@/lib/plugins/log", () => ({ writePluginLog: (...a: unknown[]) => writePluginLog(...a) }));
import resendHelper from "@/lib/resend";
import { sendPluginNotification } from "@/lib/plugins/notify";

const sent = { data: { id: "m1" }, error: null };
const refused = (message: string) => ({ data: null, error: { name: "validation_error", statusCode: 403, message } });
jest.spyOn(console, "error").mockImplementation(() => {});
beforeEach(() => {
  jest.clearAllMocks();
  send.mockResolvedValue(sent);
});

it("mails active users matching role (legacy roles mapped) or id, one message each (M8)", async () => {
  findMany.mockResolvedValue([
    { id: "u1", email: "a@x.cz", role: "admin" },
    { id: "u3", email: "c@x.cz", role: "user" },
    { id: "u4", email: "d@x.cz", role: "viewer" },
  ]);
  await sendPluginNotification("demo", { roles: ["admin"], userIds: ["u3"], subject: "S", text: "T" });
  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userStatus: "ACTIVE" } }));
  const recipients = send.mock.calls.map((c) => c[0].to);
  expect(recipients.every((r) => typeof r === "string")).toBe(true);
  expect(recipients).toContain("a@x.cz");
  expect(recipients).toContain("c@x.cz");
  expect(recipients).not.toContain("d@x.cz");
});

describe("errors, which plugins write to the log admins see", () => {
  const notify = () => sendPluginNotification("demo", { roles: ["admin"], subject: "S", text: "T" });
  beforeEach(() => findMany.mockResolvedValue([{ id: "u1", email: "a@x.cz", role: "admin" }]));

  it("has a fixed message when the mail client cannot be created", async () => {
    (resendHelper as jest.Mock).mockRejectedValueOnce(new Error("raw mail error"));
    await expect(notify()).rejects.toThrow(/^Resend API key is not configured$/);
  });

  it("names a failed delivery by its code only", async () => {
    send.mockRejectedValueOnce(new Error("raw mail error"));
    await expect(notify()).rejects.toThrow(/^Email "S" not sent to a@x.cz: send_failed$/);
  });
});

// Resend answers a refused message with { error }; it does not throw.
describe("refused messages", () => {
  const notify = () => sendPluginNotification("demo", { roles: ["admin"], subject: "S", text: "T" });
  beforeEach(() => findMany.mockResolvedValue(["a", "b", "c"].map((n) => ({ id: n, email: `${n}@x.cz`, role: "admin" }))));

  it("mails the others, logs the refusal and does not throw, so no retry mails them again", async () => {
    send.mockResolvedValueOnce(refused("Invalid recipient"));
    await notify();
    expect(send.mock.calls.map((c) => c[0].to)).toEqual(["a@x.cz", "b@x.cz", "c@x.cz"]);
    expect(writePluginLog.mock.calls).toEqual([["demo", "warn", 'Email "S" not sent to a@x.cz: validation_error']]);
  });

  it("throws when nobody was mailed, so the caller logs it and may retry", async () => {
    send.mockResolvedValue(refused("The domain is not verified"));
    await expect(notify()).rejects.toThrow(
      "not sent to a@x.cz: validation_error; b@x.cz: validation_error; c@x.cz: validation_error",
    );
    expect(send).toHaveBeenCalledTimes(3);
    expect(writePluginLog).not.toHaveBeenCalled();
  });

  it("reads the key once, so a key lost midway does not make a retry mail the others twice", async () => {
    (resendHelper as jest.Mock).mockClear();
    (resendHelper as jest.Mock).mockResolvedValueOnce({ emails: { send } }).mockRejectedValue(new Error("database gone"));
    await notify();
    (resendHelper as jest.Mock).mockImplementation(async () => ({ emails: { send } }));
    expect(send.mock.calls.map((c) => c[0].to)).toEqual(["a@x.cz", "b@x.cz", "c@x.cz"]);
    expect(resendHelper).toHaveBeenCalledTimes(1);
  });
});
