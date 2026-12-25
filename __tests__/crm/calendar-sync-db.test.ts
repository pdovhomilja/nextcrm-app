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
import { createActivity } from "@/actions/crm/activities/create-activity";
import { deleteActivity } from "@/actions/crm/activities/delete-activity";
import { updateActivity } from "@/actions/crm/activities/update-activity";
import { calendarOutboundSync } from "@/inngest/functions/calendar/outbound-sync";
import { googleCalendarSyncConnection } from "@/inngest/functions/calendar/google-sync-connection";
import { getSession } from "@/lib/auth-server";
import { upsertCalendarEvent } from "@/lib/crm/calendar/sync";
import { crmActivityTools } from "@/lib/mcp/tools/crm-activities";
import { prismadb } from "@/lib/prisma";

const tag = randomUUID().slice(0, 8);
const [rep, colleague, account, contact] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const customer = `jane-${tag}@client.example`;
const loginOf = (id: string) => `${id}@crm.example`;

const job = (fn: unknown, data: object) =>
  (fn as (ctx: unknown) => Promise<unknown>)({ event: { data }, step: { run: (_id: string, f: () => unknown) => f() } });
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
  await prismadb.crm_Activities.deleteMany({
    where: { OR: [{ calendar_events: { some: { externalId: { endsWith: tag } } } }, { createdBy: { in: [rep, colleague] } }] },
  });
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

  it("and keeps the guests Google has when he moves it", async () => {
    const guests = [{ email: customer }, { email: `cto-${tag}@client.example` }, { email: `partner-${tag}@agency.example` }];
    await read((await connect()).id, googleEvent(inDays(3), { attendees: guests }));
    const [meeting] = await meetings();
    await updateActivity({ id: meeting.id, date: inDays(5) });
    await job(calendarOutboundSync, send.mock.calls[0][0].data);
    // Google replaces the whole list with the one it gets and keeps its own when it gets none.
    expect(google.patch).toHaveBeenCalledTimes(1);
    expect(google.patch.mock.calls[0][0].requestBody).not.toHaveProperty("attendees");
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

describe("what a change in the CRM sends to Google", () => {
  /** Saves the change the way the form does and runs the job it starts. */
  const change = async (id: string, data: Omit<Parameters<typeof updateActivity>[0], "id">) => {
    send.mockClear();
    expect(await updateActivity({ id, ...data })).toHaveProperty("data");
    return job(calendarOutboundSync, send.mock.calls[0][0].data);
  };
  const sent = () => google.patch.mock.calls.map(([call]) => call.requestBody);
  const times = (start: Date, minutes: number) => ({
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + minutes * 60_000).toISOString() },
  });

  describe("for a meeting that came from Google", () => {
    const start = inDays(3);
    const fromGoogle = async (over: object = {}) => {
      await read((await connect()).id, googleEvent(start, { description: "Agenda", ...over }));
      return (await meetings())[0].id;
    };

    it.each([
      ["with an end", {}],
      ["without an end", { end: undefined }],
      ["that ends when it starts", { end: { dateTime: start.toISOString() } }],
      ["of a length that is not in whole minutes", { end: { dateTime: new Date(start.getTime() + 1_830_000).toISOString() } }],
    ])("nothing when only the title and the notes change: one %s", async (_label, over) => {
      const id = await fromGoogle(over);
      expect(await change(id, { title: "Renamed", description: "Internal note", date: start })).toEqual({ pushed: false, reason: "time-unchanged" });
      expect(google.patch).not.toHaveBeenCalled();
    });

    it("only the time when it moves or its length changes, and nothing again for the next note", async () => {
      const id = await fromGoogle();
      const moved = inDays(5);
      await change(id, { title: "Renamed", description: "Internal note", date: moved });
      await change(id, { duration: 45 });
      expect(sent()).toEqual([times(moved, 30), times(moved, 45)]);
      await change(id, { description: "Another note" });
      expect(google.patch).toHaveBeenCalledTimes(2);
    });

    it("also when the mark of its origin was overwritten", async () => {
      const id = await fromGoogle();
      expect(await change(id, { title: "Renamed", metadata: { subject: "typed as an email" } })).toMatchObject({ pushed: false });
    });
  });

  describe("for a meeting created in the CRM", () => {
    const start = inDays(3);
    const inCrm = async () => {
      await createActivity({ type: "meeting", title: "Demo", status: "scheduled", links: [], date: start, duration: 30 });
      await job(calendarOutboundSync, send.mock.calls[0][0].data);
      return (await prismadb.crm_Activities.findFirstOrThrow({ where: { createdBy: rep, deletedAt: null } })).id;
    };

    it.each([
      ["", false],
      [", also when the calendar was read before the event was recorded", true],
    ])("the title and the notes too%s", async (_label, readInBetween) => {
      const { id: connectionId } = await connect();
      google.insert.mockImplementation(async () => {
        if (readInBetween) await read(connectionId, googleEvent(start));
        return { data: googleEvent(start) };
      });
      jest.spyOn(console, "error").mockImplementation(() => {});
      const id = await inCrm();
      expect(await prismadb.crm_Activities.count({ where: { createdBy: rep } })).toBe(readInBetween ? 2 : 1);
      await change(id, { title: "Renamed", description: "Bring the offer" });
      expect(sent()).toEqual([{ summary: "Renamed", description: "Bring the offer", ...times(start, 30) }]);
    });
  });
});

it("reads the whole window again when Google no longer accepts the sync token", async () => {
  const { id } = await connect({ syncToken: "old" });
  google.list
    .mockRejectedValueOnce(Object.assign(new Error("Sync token is no longer valid"), { code: 410 }))
    .mockResolvedValueOnce({ data: { items: [googleEvent()], nextSyncToken: "new" } });

  expect(await job(googleCalendarSyncConnection, { connectionId: id })).toMatchObject({ events: 1, created: 1 });

  const [[first], [second]] = google.list.mock.calls;
  expect(first).toMatchObject({ syncToken: "old" });
  expect(second).toMatchObject({ timeMin: expect.any(String), timeMax: expect.any(String) });
  expect(second).not.toHaveProperty("syncToken");
  expect(await prismadb.calendarConnection.findUnique({ where: { id } })).toMatchObject({ syncToken: "new", isActive: true, lastSyncError: null });
});

describe("a meeting changed in the CRM is announced to the calendar sync", () => {
  const tool = (name: string, args: object) =>
    (crmActivityTools.find((t) => t.name === name)!.handler as (...a: unknown[]) => Promise<unknown>)(args, rep, { id: rep, role: "user" });
  const meeting = (type = "meeting") =>
    prismadb.crm_Activities.create({ data: { type: type as "meeting", title: "Demo", date: inDays(3), createdBy: rep } });
  const created = { title: "Demo", status: "scheduled" as const, links: [] };
  const newest = async () => (await prismadb.crm_Activities.findFirstOrThrow({ where: { createdBy: rep }, orderBy: { createdAt: "desc" } })).id;

  it.each<[string, string, (id: string) => Promise<unknown>]>([
    ["the update action", "upsert", (id) => updateActivity({ id, title: "Moved" })],
    ["the update action, cancelling", "cancel", (id) => updateActivity({ id, status: "cancelled" })],
    ["the delete action", "cancel", (id) => deleteActivity(id)],
    ["crm_update_activity", "upsert", (id) => tool("crm_update_activity", { id, title: "Moved" })],
    ["crm_update_activity, cancelling", "cancel", (id) => tool("crm_update_activity", { id, status: "cancelled" })],
    ["crm_delete_activity", "cancel", (id) => tool("crm_delete_activity", { id })],
  ])("by %s, a call is not", async (_label, action, change) => {
    await change((await meeting("call")).id);
    expect(send).not.toHaveBeenCalled();
    const { id } = await meeting();
    await change(id);
    expect(send.mock.calls).toEqual([[expect.objectContaining({ name: "crm/calendar.outbound-sync", data: { activityId: id, action } })]]);
  });

  it.each<[string, (type: "meeting" | "call") => Promise<unknown>]>([
    ["the create action", (type) => createActivity({ ...created, type, date: inDays(3) })],
    ["crm_create_activity", (type) => tool("crm_create_activity", { ...created, type, date: inDays(3).toISOString() })],
  ])("by %s, a call is not", async (_label, create) => {
    await create("call");
    expect(send).not.toHaveBeenCalled();
    await create("meeting");
    expect(send.mock.calls).toEqual([
      [expect.objectContaining({ name: "crm/calendar.outbound-sync", data: { activityId: await newest(), action: "upsert" } })],
    ]);
  });
});

describe("a Calendly booking of a known contact", () => {
  const book = async () => {
    await upsertCalendarEvent({
      source: "calendly", externalId: `booking-${tag}`, title: "Intro", startAt: inDays(3), counterpartyEmails: [customer], status: "scheduled",
    });
    return (await meetings())[0].links.map((l) => [l.entityType, l.entityId]).sort();
  };

  it("is linked to the contact's account, also when it has no open opportunity", async () => {
    expect(await book()).toEqual([["account", account], ["contact", contact]]);
  });

  it("is not linked to an archived account", async () => {
    await prismadb.crm_Accounts.update({ where: { id: account }, data: { deletedAt: new Date() } });
    expect(await book()).toEqual([["contact", contact]]);
  });
});
