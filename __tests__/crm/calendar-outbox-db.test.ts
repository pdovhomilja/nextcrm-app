/**
 * Calendar changes that Inngest did not take, on a real Postgres, with only the Inngest client replaced.
 * DB-backed: CI runs it in the integration job.
 */
const send = jest.fn();
jest.mock("@/inngest/client", () => ({
  inngest: { send, createFunction: (_config: unknown, handler: () => unknown) => handler },
}));

import { randomUUID } from "node:crypto";
import { calendarOutboundRetry } from "@/inngest/functions/calendar/outbound-retry";
import { emitCalendarOutbound } from "@/lib/crm/calendar/outbound-emit";
import { prismadb } from "@/lib/prisma";

const retry = calendarOutboundRetry as unknown as () => Promise<{ resent: number }>;
const [a, b] = [randomUUID(), randomUUID()];
const mine = { activityId: { in: [a, b] } };
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);
const add = (activityId: string, createdAt: Date) =>
  prismadb.crm_CalendarOutbox.create({ data: { activityId, createdAt } });
/** The events of this test's activities, whatever else waits in a developer's database. */
const sent = () => send.mock.calls.flatMap(([events]) => events).filter((e) => [a, b].includes(e.data.activityId));

beforeAll(async () => {
  await prismadb.crm_Activities.createMany({
    data: [a, b].map((id) => ({ id, type: "meeting" as const, title: "Outbox test", date: new Date() })),
  });
});
beforeEach(async () => {
  send.mockReset().mockResolvedValue({ ids: [] });
  jest.spyOn(console, "error").mockImplementation(() => {});
  await prismadb.crm_CalendarOutbox.deleteMany({ where: mine });
});
afterAll(async () => {
  await prismadb.crm_Activities.deleteMany({ where: { id: { in: [a, b] } } });
  await prismadb.$disconnect();
});

it("leaves nothing behind when Inngest takes the change, older lost changes included", async () => {
  await add(a, minutesAgo(30));
  await emitCalendarOutbound(a, "upsert");
  expect(await prismadb.crm_CalendarOutbox.count({ where: mine })).toBe(0);
});

it("sends a lost change again under the same event id, once per meeting", async () => {
  send.mockRejectedValue(new Error("inngest down"));
  await emitCalendarOutbound(a, "cancel");
  const [first] = send.mock.calls[0];
  await prismadb.crm_CalendarOutbox.updateMany({ where: mine, data: { createdAt: minutesAgo(10) } });
  await add(a, minutesAgo(20));
  send.mockReset().mockResolvedValue({ ids: [] });

  await retry();

  expect(sent()).toEqual([
    { id: first.id, name: "crm/calendar.outbound-sync", data: { activityId: a, action: "upsert" } },
  ]);
  expect(await prismadb.crm_CalendarOutbox.count({ where: mine })).toBe(0);
});

it("waits while a newer change of the same meeting may still be on its way", async () => {
  await add(a, minutesAgo(20));
  await add(a, new Date());
  await add(b, minutesAgo(20));
  await retry();
  expect(sent().map((e) => e.data.activityId)).toEqual([b]);
  expect(await prismadb.crm_CalendarOutbox.count({ where: { activityId: a } })).toBe(2);
});

it("keeps the changes when Inngest refuses again", async () => {
  await add(a, minutesAgo(20));
  send.mockRejectedValue(new Error("inngest down"));
  await expect(retry()).rejects.toThrow("inngest down");
  expect(await prismadb.crm_CalendarOutbox.count({ where: { activityId: a } })).toBe(1);
});
