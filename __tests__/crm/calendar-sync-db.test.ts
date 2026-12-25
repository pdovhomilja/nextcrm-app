/**
 * Calendar events and the CRM on a real Postgres: whose meeting an event becomes, what goes back to Google, and what
 * it is linked to. Only Google, Inngest and the session are replaced. DB-backed: CI runs it in the integration job.
 */
const send = jest.fn();
jest.mock("@/inngest/client", () => ({
  inngest: { send, createFunction: (_config: unknown, handler: () => unknown) => handler },
}));
const google = { list: jest.fn(), insert: jest.fn(), patch: jest.fn(), delete: jest.fn() };
jest.mock("@/lib/crm/calendar/google", () => ({ getCalendarClientForConnection: () => ({ events: google }) }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { randomUUID } from "node:crypto";
import { updateActivity } from "@/actions/crm/activities/update-activity";
import { calendarOutboundSync } from "@/inngest/functions/calendar/outbound-sync";
import { googleCalendarSyncConnection } from "@/inngest/functions/calendar/google-sync-connection";
import { getSession } from "@/lib/auth-server";
import { upsertCalendarEvent } from "@/lib/crm/calendar/sync";
import { prismadb } from "@/lib/prisma";

const tag = randomUUID().slice(0, 8);
const [rep, colleague, account, contact] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const customer = `jane-${tag}@client.example`;
const loginOf = (id: string) => `${id}@crm.example`;

const job = (fn: unknown, data: object) =>
  (fn as (ctx: unknown) => Promise<any>)({ event: { data }, step: { run: (_id: string, f: () => unknown) => f() } });
const connect = (over: object = {}) =>
  prismadb.calendarConnection.create({
    data: { userId: rep, provider: "google", accountEmail: `rep-${tag}@google.example`, refreshTokenEncrypted: "x", scopeLevel: "readwrite", ...over },
  });
const inDays = (days: number) => {
  const date = new Date(Date.now() + days * 86_400_000);
  date.setMilliseconds(0);
  return date;
};
const googleEvent = (start = inDays(3), over: object = {}) => ({
  id: `ev-${tag}`,
  status: "confirmed",
  summary: "Demo",
  organizer: { self: true },
  start: { dateTime: start.toISOString() },
  end: { dateTime: new Date(start.getTime() + 30 * 60_000).toISOString() },
  attendees: [{ email: customer }],
  ...over,
});
/** One round of reading the calendar. */
const read = (connectionId: string, ...items: object[]) => {
  google.list.mockResolvedValue({ data: { items, nextSyncToken: "next" } });
  return job(googleCalendarSyncConnection, { connectionId });
};
const meetings = () =>
  prismadb.crm_Activities.findMany({ where: { calendar_events: { some: { externalId: { endsWith: tag } } } }, include: { links: true } });

const clean = async () => {
  await prismadb.crm_Activities.deleteMany({ where: { calendar_events: { some: { externalId: { endsWith: tag } } } } });
  await prismadb.calendarConnection.deleteMany({ where: { userId: { in: [rep, colleague] } } });
  await prismadb.crm_Opportunities.deleteMany({ where: { account } });
  await prismadb.crm_Contacts.deleteMany({ where: { id: contact } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: account } });
  await prismadb.users.deleteMany({ where: { id: { in: [rep, colleague] } } });
};
beforeEach(async () => {
  jest.resetAllMocks();
  send.mockResolvedValue({ ids: [] });
  (getSession as jest.Mock).mockResolvedValue({ user: { id: rep } });
  await clean();
  for (const id of [rep, colleague]) {
    await prismadb.users.create({ data: { id, email: loginOf(id), role: "user", userStatus: "ACTIVE" } });
  }
  await prismadb.crm_Accounts.create({ data: { id: account, v: 0, name: `Client ${tag}`, assigned_to: rep } });
  await prismadb.crm_Contacts.create({ data: { id: contact, v: 0, last_name: "Client", email: customer, accountsIDs: account, assigned_to: rep } });
});
afterAll(async () => {
  await clean();
  await prismadb.$disconnect();
});

describe("a meeting from Google belongs to the user who connected the calendar", () => {
  it.each([
    ["the Google address is not his login", {}],
    ["the Google address is a colleague's login", { accountEmail: loginOf(colleague) }],
  ])("when %s: he can move it, and Google follows once", async (_label, over) => {
    const { id } = await connect(over);
    const event = googleEvent();
    expect(await read(id, event)).toMatchObject({ created: 1 });
    const [meeting] = await meetings();
    expect(meeting.createdBy).toBe(rep);

    const moved = inDays(5);
    expect(await updateActivity({ id: meeting.id, date: moved })).toHaveProperty("data");
    const [{ data }] = send.mock.calls[0];
    expect(await job(calendarOutboundSync, data)).toEqual({ pushed: true, did: "patch" });
    expect(google.patch).toHaveBeenCalledTimes(1);
    expect(google.patch.mock.calls[0][0]).toMatchObject({ eventId: event.id, requestBody: { start: { dateTime: moved.toISOString() } } });
    expect(google.insert).not.toHaveBeenCalled();

    // The next read brings our own change back.
    send.mockClear();
    expect(await read(id, googleEvent(moved))).toMatchObject({ created: 0, updated: 0, skipped: 1 });
    expect(await meetings()).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
  });

  it("also when he was deactivated since: the calendar is still his", async () => {
    await prismadb.users.update({ where: { id: rep }, data: { userStatus: "INACTIVE" } });
    await read((await connect()).id, googleEvent());
    expect((await meetings())[0].createdBy).toBe(rep);
  });

  it("writes nothing to a calendar connected for reading only", async () => {
    await read((await connect({ scopeLevel: "readonly" })).id, googleEvent());
    const [meeting] = await meetings();
    await updateActivity({ id: meeting.id, date: inDays(5) });
    expect(await job(calendarOutboundSync, send.mock.calls[0][0].data)).toEqual({ pushed: false, reason: "no-write-connection" });
    for (const call of [google.insert, google.patch, google.delete]) expect(call).not.toHaveBeenCalled();
  });

  it("creates nothing when no attendee is known", async () => {
    const { id } = await connect();
    expect(await read(id, googleEvent(inDays(3), { attendees: [{ email: `nobody-${tag}@client.example` }] }))).toMatchObject({ created: 0, skipped: 1 });
    expect(await meetings()).toEqual([]);
  });
});
