/**
 * A campaign mails no archived target, and nobody it reaches only through an
 * archived target list, whenever the archiving happens. DB-backed (CI integration
 * job): the real services and Inngest handlers against Postgres, with Resend and
 * the email renderer mocked.
 */
jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn(async () => ({})), createFunction: jest.fn((_config: object, handler: object) => handler) },
}));

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));

const mockResendSend = jest.fn();
jest.mock("@/lib/resend", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ emails: { send: mockResendSend } })),
}));
jest.mock("@/lib/campaigns/render-email", () => ({
  renderCampaignEmail: jest.fn(async ({ contentHtml }: { contentHtml: string }) => contentHtml),
}));

import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { countRecipients } from "@/actions/campaigns/count-recipients";
import { getCampaign } from "@/actions/campaigns/get-campaign";
import { getCampaigns } from "@/actions/campaigns/get-campaigns";
import { restoreTarget as restoreTargetAction } from "@/actions/crm/targets/restore-target";
import { getTargetList } from "@/actions/crm/get-target-list";
import { getTargetLists } from "@/actions/crm/get-target-lists";
import { GET as unsubscribe } from "@/app/api/campaigns/unsubscribe/route";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { campaignProcessFollowUp } from "@/inngest/functions/campaigns/process-follow-up";
import { campaignScheduleSend } from "@/inngest/functions/campaigns/schedule-send";
import { campaignSendNow } from "@/inngest/functions/campaigns/send-now";
import { campaignSendStep } from "@/inngest/functions/campaigns/send-step";
import { deleteTargetList, restoreTargetList } from "@/lib/crm/target-lists/service";
import { CampaignLockedError, CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
import { canRestoreTarget, deleteTarget, restoreTarget } from "@/lib/crm/targets/service";
import { campaignTools } from "@/lib/mcp/tools/campaigns";
import { crmTargetListTools } from "@/lib/mcp/tools/crm-target-lists";

type Handler = (ctx: { event: { data: Record<string, unknown> }; step: unknown }) => Promise<unknown>;
type Dispatched = Array<{ name: string; data: Record<string, unknown> }>;

const tag = randomUUID().slice(0, 8);
const domain = `ar-${tag}.test`;
const boss = { id: randomUUID(), role: "manager" as const };
const rep = { id: randomUUID(), role: "user" as const };
const templateId = randomUUID();
const campaignIds: string[] = [];
const listIds: string[] = [];

const address = (name = "jane") => `${name}-${randomUUID().slice(0, 6)}@${domain}`;

const insertTarget = (email = address(), data: { first_name?: string; do_not_email?: boolean } = {}) =>
  prismadb.crm_Targets.create({ data: { last_name: "Doe", email, created_by: boss.id, ...data } }) as Promise<
    { id: string; email: string }
  >;

async function insertList(campaignId: string, targetIds: string[]) {
  const id = randomUUID();
  listIds.push(id);
  await prismadb.crm_TargetLists.create({
    data: {
      id,
      name: `ar-${tag}`,
      created_by: boss.id,
      targets: { create: targetIds.map((target_id) => ({ target_id })) },
      campaign_lists: { create: { campaign_id: campaignId } },
    },
  });
  return id;
}

/** A campaign with a first email, one follow-up and one target list per group of targets. */
async function seedCampaign(status: string, ...lists: Array<Array<{ id: string }>>) {
  const campaignId = randomUUID();
  campaignIds.push(campaignId);
  await prismadb.crm_campaigns.create({ data: { id: campaignId, v: 0, name: `ar-${tag}`, status, created_by: boss.id } });
  await prismadb.crm_campaign_steps.create({
    data: { campaign_id: campaignId, order: 0, template_id: templateId, subject: "First" },
  });
  const followUp = await prismadb.crm_campaign_steps.create({
    data: { campaign_id: campaignId, order: 1, template_id: templateId, subject: "Again", delay_days: 3 },
  });
  const ids: string[] = [];
  for (const targets of lists) ids.push(await insertList(campaignId, targets.map((t) => t.id)));
  return { campaignId, followUpId: followUp.id, lists: ids };
}

function fakeStep() {
  return {
    sleepUntil: jest.fn(async () => undefined),
    sendEvent: jest.fn(async (_name: string, _events: Dispatched) => undefined),
    run: jest.fn(async (_name: string, fn: () => Promise<unknown>) => {
      const result = await fn();
      return result === undefined ? undefined : JSON.parse(JSON.stringify(result));
    }),
  };
}

/** Runs a campaign job and returns the send-step events it fans out, without running them. */
async function dispatch(job: unknown, data: Record<string, unknown>) {
  const step = fakeStep();
  await (job as Handler)({ event: { data: { scheduledAt: new Date().toISOString(), ...data } }, step });
  return step.sendEvent.mock.calls.flatMap(([, events]) => events).filter((e) => e.name === "campaigns/send-step");
}

async function runSends(events: Dispatched) {
  for (const event of events) await (campaignSendStep as unknown as Handler)({ event, step: fakeStep() });
}

const runJob = async (job: unknown, data: Record<string, unknown>) => runSends(await dispatch(job, data));

const followUp = ({ campaignId, followUpId }: { campaignId: string; followUpId: string }) =>
  dispatch(campaignProcessFollowUp, { campaignId, stepId: followUpId });

/** What campaigns_resume does: the campaign back to sending, then send-now. */
async function resume(campaignId: string) {
  await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "sending" } });
  await runJob(campaignSendNow, { campaignId });
}

const mailedTo = () => mockResendSend.mock.calls.map(([mail]) => mail.to as string).sort();

const campaignState = (id: string) =>
  prismadb.crm_campaigns.findUniqueOrThrow({ where: { id }, select: { status: true, sent_at: true } });

const sendsOf = (campaignId: string) =>
  prismadb.crm_campaign_sends.findMany({
    where: { campaign_id: campaignId },
    select: { target_id: true, email: true, status: true, step: { select: { order: true } } },
  });

beforeAll(async () => {
  await prismadb.users.create({
    data: { id: boss.id, email: `boss@${domain}`, name: `boss-${tag}`, role: "manager", userStatus: "ACTIVE" },
  });
  await prismadb.users.create({
    data: { id: rep.id, email: `rep@${domain}`, name: `rep-${tag}`, role: "user", userStatus: "ACTIVE" },
  });
  await prismadb.crm_campaign_templates.create({
    data: { id: templateId, name: `ar-${tag}`, content_html: "<p>Hi {{first_name}}</p>", content_json: {} },
  });
});

beforeEach(() => {
  (getSession as jest.Mock).mockResolvedValue({ user: boss });
  mockResendSend.mockReset();
  mockResendSend.mockImplementation(async () => ({ data: { id: `resend-${randomUUID()}` }, error: null }));
});

afterAll(async () => {
  await prismadb.crm_campaign_sends.deleteMany({ where: { campaign_id: { in: campaignIds } } });
  await prismadb.crm_campaigns.deleteMany({ where: { id: { in: campaignIds } } });
  await prismadb.crm_TargetLists.deleteMany({ where: { id: { in: listIds } } });
  await prismadb.crm_AuditLog.deleteMany({ where: { userId: { in: [boss.id, rep.id] } } });
  await prismadb.crm_Targets.deleteMany({ where: { created_by: { in: [boss.id, rep.id] } } });
  await prismadb.crm_campaign_templates.deleteMany({ where: { id: templateId } });
  await prismadb.users.deleteMany({ where: { id: { in: [boss.id, rep.id] } } });
  await prismadb.$disconnect();
});

describe.each([
  ["sent now", campaignSendNow, "sending"],
  ["scheduled", campaignScheduleSend, "scheduled"],
])("a campaign %s", (_name, job, status) => {
  it("leaves out a target archived before", async () => {
    const [archived, live] = [await insertTarget(), await insertTarget()];
    const { campaignId } = await seedCampaign(status, [archived, live]);
    await deleteTarget(boss, archived.id);

    await runJob(job, { campaignId });

    expect(mailedTo()).toEqual([live.email]);
    expect(await sendsOf(campaignId)).toMatchObject([{ target_id: live.id }]);
    expect((await campaignState(campaignId)).status).toBe("sent");
  });

  it("leaves out the members of a list archived before", async () => {
    const [member, live] = [await insertTarget(), await insertTarget()];
    const { campaignId, lists } = await seedCampaign(status, [member], [live]);
    await deleteTargetList(boss, lists[0]);

    await runJob(job, { campaignId });

    expect(mailedTo()).toEqual([live.email]);
    expect(await sendsOf(campaignId)).toMatchObject([{ target_id: live.id }]);
  });

  it("mails an address once when only one of its targets and lists is live", async () => {
    const email = address();
    const [archived, inArchivedList, live] = [await insertTarget(email), await insertTarget(email), await insertTarget(email)];
    const { campaignId, lists } = await seedCampaign(status, [archived, live], [inArchivedList, live]);
    await deleteTarget(boss, archived.id);
    await deleteTargetList(boss, lists[1]);

    await runJob(job, { campaignId });

    expect(mailedTo()).toEqual([email]);
    expect(await sendsOf(campaignId)).toMatchObject([{ target_id: live.id, status: "sent" }]);
  });

  it("mails a target that is archived and restored before", async () => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign(status, [target]);
    await deleteTarget(boss, target.id);
    await restoreTarget(boss, target.id);

    await runJob(job, { campaignId });

    expect(mailedTo()).toEqual([target.email]);
  });

  it("sends nothing to a target or list archived after the emails were queued", async () => {
    const [archived, member, live] = [await insertTarget(), await insertTarget(), await insertTarget()];
    const { campaignId, lists } = await seedCampaign(status, [archived, live], [member]);
    const queued = await dispatch(job, { campaignId });
    expect(queued).toHaveLength(3);
    await deleteTarget(boss, archived.id);
    await deleteTargetList(boss, lists[1]);

    await runSends(queued);

    expect(mailedTo()).toEqual([live.email]);
    const statuses = Object.fromEntries((await sendsOf(campaignId)).map((s) => [s.target_id, s.status]));
    expect(statuses).toEqual({ [archived.id]: "skipped", [member.id]: "skipped", [live.id]: "sent" });
    expect((await campaignState(campaignId)).status).toBe("sent");
  });
});

describe("an email already queued", () => {
  it("still goes out when its target is also in a live list of the campaign", async () => {
    const target = await insertTarget();
    const { campaignId, lists } = await seedCampaign("sending", [target], [target]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    await deleteTargetList(boss, lists[0]);

    await runSends(queued);

    expect(mailedTo()).toEqual([target.email]);
  });

  it("goes once to the live target with the same address, with that target's data", async () => {
    const email = address();
    const archived = await insertTarget(email, { first_name: "Old" });
    const { campaignId } = await seedCampaign("sending", [archived]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    const live = await insertTarget(email, { first_name: "New" });
    await insertList(campaignId, [live.id]);
    await deleteTarget(boss, archived.id);

    await runSends(queued);
    await resume(campaignId);

    expect(mailedTo()).toEqual([email]);
    expect(mockResendSend.mock.calls[0][0].html).toBe("<p>Hi New</p>");
    expect(await sendsOf(campaignId)).toMatchObject([{ target_id: live.id, email, status: "sent" }]);
  });

  it.each([
    ["is in no live list of the campaign", async (_campaignId: string, email: string) => { await insertTarget(email); }],
    ["opted out", async (campaignId: string, email: string) => {
      await insertList(campaignId, [(await insertTarget(email, { do_not_email: true })).id]);
    }],
  ])("is withheld when the other target with the address %s", async (_name, addOther) => {
    const archived = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [archived]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    await addOther(campaignId, archived.email);
    await deleteTarget(boss, archived.id);

    await runSends(queued);

    expect(mailedTo()).toEqual([]);
  });

  it("is withheld when the other target with the address already got this email", async () => {
    const [archived, other] = [await insertTarget(), await insertTarget()];
    const { campaignId } = await seedCampaign("sending", [archived, other]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    const ofOther = (await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: campaignId, target_id: other.id } })).id;
    await runSends(queued.filter((e) => e.data.sendId === ofOther));
    await prismadb.crm_Targets.update({ where: { id: other.id }, data: { email: archived.email } });
    await deleteTarget(boss, archived.id);

    await runSends(queued);

    expect(mailedTo()).toEqual([other.email]);
    expect((await campaignState(campaignId)).status).toBe("sent");
  });

  it("is not handed to another target when its own target opted out", async () => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [target]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    await insertList(campaignId, [(await insertTarget(target.email)).id]);
    await prismadb.crm_Targets.update({ where: { id: target.id }, data: { do_not_email: true } });
    await deleteTarget(boss, target.id);

    await runSends(queued);

    expect(mailedTo()).toEqual([]);
  });

  it.each([
    ["is archived", (id: string) => deleteTarget(boss, id)],
    ["opts out", (id: string) => prismadb.crm_Targets.update({ where: { id }, data: { do_not_email: true } })],
  ])("is withheld when the target %s between two attempts to send", async (_name, change) => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [target]);
    const [event] = await dispatch(campaignSendNow, { campaignId });
    const step = fakeStep();
    const run = step.run.getMockImplementation()!;
    step.run.mockImplementation(async (name, fn) => {
      if (name === "send-email") await change(target.id);
      return run(name, fn);
    });

    await (campaignSendStep as unknown as Handler)({ event, step });

    expect(mailedTo()).toEqual([]);
    expect(await sendsOf(campaignId)).toMatchObject([{ status: "skipped" }]);
  });
});

describe("a follow-up", () => {
  /** A campaign whose first email went out to the members of each list. */
  async function firstEmailSent(...lists: Array<Array<{ id: string }>>) {
    const seeded = await seedCampaign("sending", ...lists);
    await runJob(campaignSendNow, { campaignId: seeded.campaignId });
    mockResendSend.mockClear();
    return seeded;
  }

  it("leaves out a target and a list archived between the steps", async () => {
    const [archived, member, live] = [await insertTarget(), await insertTarget(), await insertTarget()];
    const seeded = await firstEmailSent([archived, live], [member]);
    await deleteTarget(boss, archived.id);
    await deleteTargetList(boss, seeded.lists[1]);

    const queued = await followUp(seeded);
    expect(queued).toHaveLength(1);
    await runSends(queued);

    expect(mailedTo()).toEqual([live.email]);
    // The first email stays in the history.
    const first = (await sendsOf(seeded.campaignId)).filter((s) => s.step.order === 0);
    expect(first.map((s) => s.status)).toEqual(["sent", "sent", "sent"]);
  });

  it("goes to a target and a list restored before it", async () => {
    const [target, member] = [await insertTarget(), await insertTarget()];
    const seeded = await firstEmailSent([target], [member]);
    await deleteTarget(boss, target.id);
    await deleteTargetList(boss, seeded.lists[1]);
    await restoreTarget(boss, target.id);
    await restoreTargetList(boss, seeded.lists[1]);

    await runSends(await followUp(seeded));

    expect(mailedTo()).toEqual([target.email, member.email].sort());
  });

  it("is withheld when the target is archived after it was queued", async () => {
    const target = await insertTarget();
    const seeded = await firstEmailSent([target]);
    const queued = await followUp(seeded);
    expect(queued).toHaveLength(1);
    await deleteTarget(boss, target.id);

    await runSends(queued);

    expect(mailedTo()).toEqual([]);
  });

  it("goes once to the live target with the same address", async () => {
    const email = address();
    const [archived, live] = [await insertTarget(email), await insertTarget(email)];
    const seeded = await firstEmailSent([archived, live]);
    const [{ target_id: mailedId }] = await sendsOf(seeded.campaignId);
    await deleteTarget(boss, mailedId);

    await runSends(await followUp(seeded));

    expect(mailedTo()).toEqual([email]);
  });
});

describe("resuming a paused campaign", () => {
  it("does not mail an address again through another target", async () => {
    const email = address();
    const first = await insertTarget(email);
    const { campaignId } = await seedCampaign("sending", [first]);
    await runJob(campaignSendNow, { campaignId });
    await insertList(campaignId, [(await insertTarget(email)).id]);
    await deleteTarget(boss, first.id);

    await resume(campaignId);

    expect(mailedTo()).toEqual([email]);
  });

  it("mails a target that was left out and is restored, once", async () => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [target]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    await deleteTarget(boss, target.id);
    await runSends(queued);
    expect(mailedTo()).toEqual([]);

    await restoreTarget(boss, target.id);
    await resume(campaignId);
    await resume(campaignId);

    expect(mailedTo()).toEqual([target.email]);
  });
});

it("the unsubscribe link of an archived target still works", async () => {
  const target = await insertTarget();
  const { campaignId } = await seedCampaign("sending", [target]);
  await runJob(campaignSendNow, { campaignId });
  await deleteTarget(boss, target.id);
  const { unsubscribe_token } = await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: campaignId } });

  const res = await unsubscribe(new NextRequest(`http://localhost/api/campaigns/unsubscribe?token=${unsubscribe_token}`));

  expect(res.status).toBe(200);
  expect(await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: campaignId } })).toMatchObject({
    status: "sent",
    unsubscribed_at: expect.any(Date),
  });
  expect((await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: target.id } })).do_not_email).toBe(true);
});

describe("the number of recipients shown", () => {
  /** The number in All Campaigns and on the campaign's page, which must agree. */
  async function shownFor(campaignId: string, unsent = 0) {
    const inTable = (await getCampaigns()).find((c) => c.id === campaignId)?.recipients;
    const page = await getCampaign(campaignId);
    expect(page?.recipients).toBe(inTable);
    // Its table lists the same people, once their sends exist.
    if (page?.sends.length) expect(page.sends).toHaveLength(inTable as number - unsent);
    return inTable;
  }

  /** Two lists in which only two addresses can be mailed. */
  async function mixedLists(status: string) {
    const [live, archived, inArchivedList, optedOut] = [
      await insertTarget(), await insertTarget(), await insertTarget(), await insertTarget(address(), { do_not_email: true }),
    ];
    const inBoth = await insertTarget();
    const twin = await insertTarget(inBoth.email);
    const noEmail = await prismadb.crm_Targets.create({ data: { last_name: `ar-${tag}`, created_by: boss.id } });
    // Unsubscribed from an earlier campaign; another target carries the address now.
    const gone = await insertTarget();
    const earlier = await seedCampaign("sending", [gone]);
    await runJob(campaignSendNow, { campaignId: earlier.campaignId });
    await prismadb.crm_campaign_sends.updateMany({ where: { campaign_id: earlier.campaignId }, data: { unsubscribed_at: new Date() } });
    const unsubscribed = await insertTarget(gone.email.toUpperCase());
    mockResendSend.mockClear();

    const seeded = await seedCampaign(status, [live, archived, optedOut, inBoth, twin, noEmail, unsubscribed], [inBoth], [inArchivedList]);
    await deleteTarget(boss, archived.id);
    await deleteTargetList(boss, seeded.lists[2]);
    return { ...seeded, mailable: [live.email, inBoth.email].sort() };
  }

  it("is the number mailed, in the wizard and on a scheduled campaign", async () => {
    const { campaignId, lists, mailable } = await mixedLists("scheduled");
    const inWizard = await countRecipients(lists);
    const onCampaign = await shownFor(campaignId);

    await runJob(campaignScheduleSend, { campaignId });

    expect(mailedTo()).toEqual(mailable);
    expect([inWizard, onCampaign]).toEqual([2, 2]);
  });

  it("drops a target and a list archived while the campaign is paused, also after the resume", async () => {
    const [archived, member, live] = [await insertTarget(), await insertTarget(), await insertTarget()];
    const { campaignId, lists } = await seedCampaign("sending", [archived, live], [member]);
    await dispatch(campaignSendNow, { campaignId });
    expect(await shownFor(campaignId)).toBe(3);
    await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "paused" } });
    await deleteTarget(boss, archived.id);
    await deleteTargetList(boss, lists[1]);

    const paused = await shownFor(campaignId);
    await resume(campaignId);

    expect(mailedTo()).toEqual([live.email]);
    expect([paused, await shownFor(campaignId)]).toEqual([1, 1]);
    const stats = campaignTools.find((t) => t.name === "campaigns_get_stats")!;
    const { data } = (await (stats.handler as (a: object, id: string, u: object) => Promise<unknown>)({ id: campaignId }, boss.id, boss)) as {
      data: { total: number; sent: number };
    };
    expect(data).toMatchObject({ total: 1, sent: 1, failed: 0 });
  });

  it("counts the live target an archived one's email goes to", async () => {
    const archived = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [archived]);
    await dispatch(campaignSendNow, { campaignId });
    await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "paused" } });
    await insertList(campaignId, [(await insertTarget(archived.email)).id]);
    await deleteTarget(boss, archived.id);

    const paused = await shownFor(campaignId, 1);
    await resume(campaignId);

    expect(mailedTo()).toEqual([archived.email]);
    expect([paused, await shownFor(campaignId)]).toEqual([1, 1]);
  });

  it("keeps the emails already sent after their target is archived", async () => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [target]);
    await runJob(campaignSendNow, { campaignId });

    await deleteTarget(boss, target.id);

    expect(await shownFor(campaignId)).toBe(1);
    expect((await getCampaign(campaignId))?.sends).toMatchObject([{ email: target.email, status: "sent" }]);
  });

  it("counts only lists the caller can see, and takes only list ids", async () => {
    const { lists } = await seedCampaign("draft", [await insertTarget()]);
    expect(await countRecipients(lists)).toBe(1);
    (getSession as jest.Mock).mockResolvedValue({ user: { id: randomUUID(), role: "user" } });

    expect(await countRecipients(lists)).toBe(0);
    expect(await countRecipients([{ not: "x" }, "x"] as never)).toBe(0);
  });

  it("does not tell a user that an address unsubscribed", async () => {
    const gone = await insertTarget();
    const earlier = await seedCampaign("sending", [gone]);
    await runJob(campaignSendNow, { campaignId: earlier.campaignId });
    await prismadb.crm_campaign_sends.updateMany({ where: { campaign_id: earlier.campaignId }, data: { unsubscribed_at: new Date() } });
    const again = await insertTarget(gone.email);
    const { campaignId, lists } = await seedCampaign("draft", [again]);
    await prismadb.crm_TargetLists.update({ where: { id: lists[0] }, data: { created_by: rep.id } });
    await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { created_by: rep.id } });
    expect([await countRecipients(lists), await shownFor(campaignId)]).toEqual([0, 0]);

    (getSession as jest.Mock).mockResolvedValue({ user: rep });

    expect([await countRecipients(lists), await shownFor(campaignId)]).toEqual([1, 1]);
  });

  it("a target list shows its live targets only", async () => {
    const [archived, live] = [await insertTarget(), await insertTarget()];
    const { lists: [listId] } = await seedCampaign("draft", [archived, live]);
    await deleteTarget(boss, archived.id);

    expect((await getTargetLists()).find((l) => l.id === listId)?._count.targets).toBe(1);
    expect((await getTargetList(listId))?.targets.map((t) => t.target_id)).toEqual([live.id]);
    const get = crmTargetListTools.find((t) => t.name === "crm_get_target_list")!;
    const { data } = (await (get.handler as (a: object, id: string, u: object) => Promise<unknown>)(
      { id: listId, limit: 10, offset: 0 }, boss.id, boss)) as { data: { targets: Array<{ target_id: string }>; _count: { targets: number } } };
    expect([data.targets.map((t) => t.target_id), data._count.targets]).toEqual([[live.id], 1]);
  });
});

describe("a campaign with no recipients left ends without being reported as sent", () => {
  const NOBODY = { status: "no_recipients", sent_at: null };

  it.each([
    ["sent now", campaignSendNow, "sending"],
    ["scheduled", campaignScheduleSend, "scheduled"],
  ])("%s, everyone archived before", async (_name, job, status) => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign(status, [target]);
    await deleteTarget(boss, target.id);

    await runJob(job, { campaignId });

    expect(await campaignState(campaignId)).toEqual(NOBODY);
  });

  it("everyone archived after the emails were queued, and no follow-up goes out", async () => {
    const target = await insertTarget();
    const seeded = await seedCampaign("sending", [target]);
    const queued = await dispatch(campaignSendNow, { campaignId: seeded.campaignId });
    await deleteTarget(boss, target.id);

    await runSends(queued);
    await runSends(await followUp(seeded));

    expect(await campaignState(seeded.campaignId)).toEqual(NOBODY);
    expect(mailedTo()).toEqual([]);
  });

  it("a campaign that already mailed someone is still sent", async () => {
    const [first, second] = [await insertTarget(), await insertTarget()];
    const { campaignId } = await seedCampaign("sending", [first, second]);
    const [one, two] = await dispatch(campaignSendNow, { campaignId });
    await runSends([one]);
    await deleteTarget(boss, first.id);
    await deleteTarget(boss, second.id);

    await runSends([two]);

    expect(await campaignState(campaignId)).toEqual({ status: "sent", sent_at: expect.any(Date) });
  });
});

describe("restoring a target in a list a campaign uses", () => {
  /** The rep's own archived target, in a list of a campaign with this status. */
  async function archivedTarget(status: string) {
    const target = await prismadb.crm_Targets.create({ data: { last_name: "Doe", email: address(), created_by: rep.id } });
    const { campaignId } = await seedCampaign(status, [target]);
    await deleteTarget(rep, target.id);
    return { id: target.id, campaignId };
  }
  const isArchived = async (id: string) =>
    (await prismadb.crm_Targets.findUniqueOrThrow({ where: { id } })).deletedAt !== null;
  const restoredRows = (id: string) => prismadb.crm_AuditLog.count({ where: { entityId: id, action: "restored" } });

  it.each(["scheduled", "sending", "paused"])("%s: takes a manager", async (status) => {
    const { id } = await archivedTarget(status);

    expect(await canRestoreTarget(rep, id)).toBe(false);
    await expect(restoreTarget(rep, id)).rejects.toThrow(CampaignLockedError);
    (getSession as jest.Mock).mockResolvedValue({ user: rep });
    expect(await restoreTargetAction(id)).toEqual({ error: CAMPAIGN_LOCKED_MESSAGE });
    expect([await isArchived(id), await restoredRows(id)]).toEqual([true, 0]);

    expect(await canRestoreTarget(boss, id)).toBe(true);
    await restoreTarget(boss, id);
    expect([await isArchived(id), await restoredRows(id)]).toEqual([false, 1]);
  });

  it.each(["draft", "sent", "no_recipients"])("%s: its creator may", async (status) => {
    const { id } = await archivedTarget(status);

    expect(await canRestoreTarget(rep, id)).toBe(true);
    await restoreTarget(rep, id);

    expect(await isArchived(id)).toBe(false);
  });

  it("does not tell a user about a campaign on a target that is not his", async () => {
    const target = await insertTarget();
    await seedCampaign("scheduled", [target]);
    await deleteTarget(boss, target.id);

    await expect(restoreTarget(rep, target.id)).rejects.toThrow("forbidden");
  });
});
