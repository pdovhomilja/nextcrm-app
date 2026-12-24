jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
jest.mock("@/lib/prisma", () => ({
  prismadb: { crm_CalendarOutbox: { create: jest.fn(), deleteMany: jest.fn() } },
}));

import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { emitCalendarOutbound } from "../outbound-emit";

const send = inngest.send as jest.Mock;
const createPending = prismadb.crm_CalendarOutbox.create as jest.Mock;
const deletePending = prismadb.crm_CalendarOutbox.deleteMany as jest.Mock;
const pending = { id: "out1", createdAt: new Date("2026-12-24T10:00:00Z") };

describe("emitCalendarOutbound", () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    createPending.mockResolvedValue(pending);
    deletePending.mockResolvedValue({ count: 1 });
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    consoleErrorSpy.mockRestore();
  });

  it("sends the outbound event", async () => {
    send.mockResolvedValue({ ids: ["1"] });
    await emitCalendarOutbound("act1", "upsert");
    expect(send).toHaveBeenCalledWith({
      id: "out1",
      name: "crm/calendar.outbound-sync",
      data: { activityId: "act1", action: "upsert" },
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("records the change before sending, and forgets it and older ones once Inngest has it", async () => {
    send.mockResolvedValue({ ids: ["1"] });
    await emitCalendarOutbound("act1", "upsert");
    expect(createPending.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]);
    expect(deletePending).toHaveBeenCalledWith({
      where: { activityId: "act1", createdAt: { lte: pending.createdAt } },
    });
  });

  it("still sends when the change could not be recorded", async () => {
    createPending.mockRejectedValue(new Error("db down"));
    send.mockResolvedValue({ ids: ["1"] });
    await emitCalendarOutbound("act1", "upsert");
    expect(send).toHaveBeenCalledWith({
      name: "crm/calendar.outbound-sync",
      data: { activityId: "act1", action: "upsert" },
    });
    expect(deletePending).not.toHaveBeenCalled();
  });

  it("swallows send failures and logs them (never breaks the user's save)", async () => {
    send.mockRejectedValue(new Error("inngest down"));
    await expect(
      emitCalendarOutbound("act1", "cancel")
    ).resolves.toBeUndefined();
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[calendar-outbound] emit failed:",
      "inngest down"
    );
    // Left for the retry job
    expect(deletePending).not.toHaveBeenCalled();
  });

  it("returns promptly when send hangs, without an unhandled rejection", async () => {
    jest.useFakeTimers();
    let rejectSend!: (error: Error) => void;
    send.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSend = reject;
        })
    );

    const emitPromise = emitCalendarOutbound("act1", "upsert");

    // Advance past the internal emit timeout without the send ever
    // resolving — the helper must not block the caller waiting on it.
    await jest.advanceTimersByTimeAsync(2000);
    await expect(emitPromise).resolves.toBeUndefined();

    // A rejection arriving after the race has already settled must still
    // be observed (not surface as an unhandled rejection) and logged.
    rejectSend(new Error("late failure"));
    await Promise.resolve();
    await Promise.resolve();
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[calendar-outbound] emit failed:",
      "late failure"
    );
    expect(deletePending).not.toHaveBeenCalled();
  });
});
