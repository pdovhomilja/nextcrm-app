jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: jest.fn((_config: unknown, handler: unknown) => handler) },
}));
const send = jest.fn();
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn(async () => ({ emails: { send } })) }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn(), findMany: jest.fn() },
    crm_Report_Schedule: { findMany: jest.fn(), update: jest.fn() },
  },
}));
jest.mock("@/actions/reports/users", () => ({ getUserGrowth: jest.fn(async () => []) }));

import { prismadb } from "@/lib/prisma";
import { reportSendScheduled } from "@/inngest/functions/reports/send-scheduled";

const run = reportSendScheduled as unknown as (ctx: { step: unknown }) => Promise<unknown>;
const step = { run: async (_id: string, fn: () => unknown) => fn() };
const schedule = (over: Record<string, unknown> = {}) => ({
  id: "s1", createdBy: "u1", cronExpression: "0 9 * * *", createdAt: new Date(), lastSentAt: null, format: "csv",
  recipients: ["colleague@crm.example"], reportConfig: { name: "Growth", category: "users", filters: {} }, ...over,
});
const owner = (role: string) =>
  (prismadb.users.findUnique as jest.Mock).mockResolvedValue({ id: "u1", role, userStatus: "ACTIVE" });

describe("scheduled report sending", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    send.mockResolvedValue({ data: { id: "m1" }, error: null });
    owner("admin");
    (prismadb.users.findMany as jest.Mock).mockResolvedValue([{ email: "colleague@crm.example" }]);
  });

  it("sends a supported schedule that is due", async () => {
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([schedule()]);
    await run({ step });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["never sent", null],
    ["last sent a month ago", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)],
  ])("never sends an unsupported stored schedule (%s)", async (_label, lastSentAt) => {
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([schedule({ cronExpression: "x", lastSentAt })]);
    await run({ step });
    expect(send).not.toHaveBeenCalled();
  });

  it("warns once per run with the ids of unsupported stored schedules", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([
      schedule({ id: "bad1", cronExpression: "x" }),
      schedule({ id: "ok1", lastSentAt: new Date() }),
      schedule({ id: "bad2", cronExpression: "*/5 * * * *" }),
    ]);
    await run({ step });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toEqual(expect.stringContaining("bad1, bad2"));
    warn.mockRestore();
  });

  it("does not resend a weekly schedule after an hour", async () => {
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([
      schedule({ cronExpression: "0 9 * * 1", lastSentAt: new Date(Date.now() - 60 * 60 * 1000) }),
    ]);
    await run({ step });
    expect(send).not.toHaveBeenCalled();
  });

  it("mails only active users when a user owns the schedule", async () => {
    owner("user");
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([
      schedule({ recipients: ["colleague@crm.example", "someone@outside.example"] }),
    ]);
    await run({ step });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: ["colleague@crm.example"] }), expect.anything());
  });

  it("sends nothing when no allowed recipient is left", async () => {
    owner("user");
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([schedule({ recipients: ["someone@outside.example"] })]);
    await run({ step });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends to at most 10 recipients", async () => {
    const many = Array.from({ length: 12 }, (_, i) => `r${i}@outside.example`);
    (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue([schedule({ recipients: many })]);
    await run({ step });
    expect(send.mock.calls[0][0].to).toEqual(many.slice(0, 10));
  });

  const refused = (name: string, statusCode: number) => ({ data: null, error: { name, statusCode, message: "raw text" } });
  const DAY = 24 * 60 * 60 * 1000;
  const schedules = (...rows: unknown[]) => (prismadb.crm_Report_Schedule.findMany as jest.Mock).mockResolvedValue(rows);
  const marked = () => (prismadb.crm_Report_Schedule.update as jest.Mock).mock.calls.map((c) => c[0].where.id);
  const keys = () => send.mock.calls.map((c) => c[1].idempotencyKey);

  it("leaves a refused schedule due for the next run and still sends the others", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    schedules(schedule(), schedule({ id: "s2" }));
    send.mockResolvedValueOnce(refused("validation_error", 403));
    expect(await run({ step })).toEqual({ processed: 2, notSent: 1 });
    expect(marked()).toEqual(["s2"]);
    expect(log.mock.calls).toEqual([["[reportSendScheduled s1] email not sent: validation_error"]]);
    log.mockRestore();
  });

  it("does not mail again when only the date could not be saved and the step is repeated", async () => {
    schedules(schedule());
    (prismadb.crm_Report_Schedule.update as jest.Mock).mockRejectedValueOnce(new Error("database gone"));
    const done = new Map<string, unknown>(); // what Inngest does: a finished step is not run again
    const memo = { run: async (id: string, fn: () => unknown) => {
      if (!done.has(id)) done.set(id, await fn());
      return done.get(id);
    } };
    await expect(run({ step: memo })).rejects.toThrow("database gone");
    expect(await run({ step: memo })).toEqual({ processed: 1, notSent: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(marked()).toEqual(["s1", "s1"]);
  });

  it("uses the same key in a later run, and takes a changed attachment under it as already sent", async () => {
    schedules(schedule());
    (prismadb.crm_Report_Schedule.update as jest.Mock).mockRejectedValueOnce(new Error("database gone"));
    await expect(run({ step })).rejects.toThrow("database gone");
    send.mockResolvedValueOnce(refused("invalid_idempotent_request", 409));
    expect(await run({ step })).toEqual({ processed: 1, notSent: 0 });
    expect(keys()[1]).toBe(keys()[0]);
    expect(marked()).toEqual(["s1", "s1"]);
  });

  it("has another key for another schedule, date or recipient group", async () => {
    schedules(
      schedule(),
      schedule({ id: "s2" }),
      schedule({ lastSentAt: new Date(Date.now() - 2 * DAY) }),
      schedule({ lastSentAt: new Date(Date.now() - 3 * DAY) }),
      schedule({ recipients: ["other@crm.example"] }),
      schedule({ recipients: ["b@crm.example", "a@crm.example"] }),
      schedule({ recipients: ["a@crm.example", "b@crm.example"] }),
    );
    await run({ step });
    expect(new Set(keys()).size).toBe(6); // the last two are the same group
    expect(Math.max(...keys().map((k) => k.length))).toBeLessThanOrEqual(256);
  });

  it.each([
    ["first report", { createdAt: new Date(Date.now() - DAY - 1000) }],
    ["daily report", { lastSentAt: new Date(Date.now() - 2 * DAY - 1000) }],
  ])("gives up on a %s 24 hours after it was due and waits for the next date", async (_label, over) => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    schedules(schedule(over));
    send.mockResolvedValue(refused("validation_error", 403));
    expect(await run({ step })).toEqual({ processed: 1, notSent: 1 });
    expect(marked()).toEqual(["s1"]);
    expect(log).toHaveBeenLastCalledWith("[reportSendScheduled s1] gave up after 24 hours, next try on the next date");
    log.mockRestore();
  });

  it("still tries again shortly before the 24 hours are over", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    schedules(schedule({ lastSentAt: new Date(Date.now() - 2 * DAY + 60_000) }));
    send.mockResolvedValue(refused("validation_error", 403));
    await run({ step });
    expect(marked()).toEqual([]);
    log.mockRestore();
  });

  it("reads dates that Inngest hands over as text", async () => {
    schedules(schedule({ lastSentAt: new Date(Date.now() - 2 * DAY).toISOString(), createdAt: new Date().toISOString() }));
    await run({ step });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
