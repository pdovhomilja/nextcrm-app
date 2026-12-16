/**
 * A campaign mails no archived target, and nobody it reaches only through an
 * archived target list, whenever the archiving happens. DB-backed (CI integration
 * job): the real services and Inngest handlers against Postgres, with Resend and
 * the email renderer mocked.
 */
jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn(async () => ({})), createFunction: jest.fn((config: object, handler: object) => Object.assign(handler, { config })) },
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
import fs from "node:fs";
import { NextRequest } from "next/server";
import { countRecipients } from "@/actions/campaigns/count-recipients";
import { getCampaign } from "@/actions/campaigns/get-campaign";
import { getCampaigns } from "@/actions/campaigns/get-campaigns";
import { getCampaignPerformance, getCampaignROI, getTopTemplates } from "@/actions/reports/campaigns";
import { getDashboardKPIs } from "@/actions/reports/dashboard";
import { restoreTarget as restoreTargetAction } from "@/actions/crm/targets/restore-target";
import { getTargetList } from "@/actions/crm/get-target-list";
import { getTargetLists } from "@/actions/crm/get-target-lists";
import { GET as unsubscribe } from "@/app/api/campaigns/unsubscribe/route";
import { getSession } from "@/lib/auth-server";
import { getReportScope } from "@/lib/authz/scopes/report-scope";
import { renderCampaignEmail } from "@/lib/campaigns/render-email";
import { prismadb } from "@/lib/prisma";
import { campaignProcessFollowUp } from "@/inngest/functions/campaigns/process-follow-up";
import { campaignScheduleSend } from "@/inngest/functions/campaigns/schedule-send";
import { campaignSendNow } from "@/inngest/functions/campaigns/send-now";
import { campaignSendStep } from "@/inngest/functions/campaigns/send-step";
import { deleteTargetList, restoreTargetList } from "@/lib/crm/target-lists/service";
import { assertCampaignEditable, CampaignLockedError, CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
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

/** A step that keeps finished steps, as Inngest does when it runs a failed run again. */
function memoStep() {
  const done = new Map<string, unknown>();
  const step = fakeStep();
  const run = step.run.getMockImplementation()!;
  step.run.mockImplementation(async (name, fn) => {
    if (!done.has(name)) done.set(name, await run(name, fn));
    return done.get(name) as never;
  });
  return step;
}

const runSend = (event: Dispatched[number], step: unknown) => (campaignSendStep as unknown as Handler)({ event, step });

/** What Inngest calls once a run has used up its retries. */
const giveUp = (event: Dispatched[number], message = "no answer") =>
  (campaignSendStep as unknown as { config: { onFailure: (ctx: object) => Promise<unknown> } }).config.onFailure({
    event: { data: { event } }, error: new Error(message), step: fakeStep(),
  });

const refusal = { data: null, error: { name: "validation_error", statusCode: 422, message: "refused" } };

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

const callTool = async (name: string, args: object, user: { id: string; role: string } = boss) =>
  (await (campaignTools.find((t) => t.name === name)!.handler as unknown as (a: object, id: string, u: object) => Promise<{ data: never }>)(
    args, user.id, user)).data as unknown as Record<string, unknown>;

const mailedTo = () => mockResendSend.mock.calls.map(([mail]) => mail.to as string).sort();

const campaignState = (id: string) =>
  prismadb.crm_campaigns.findUniqueOrThrow({ where: { id }, select: { status: true, sent_at: true } });

const sendsOf = (campaignId: string) =>
  prismadb.crm_campaign_sends.findMany({
    where: { campaign_id: campaignId },
    select: { target_id: true, email: true, status: true, error_message: true, step: { select: { order: true } } },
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

describe("a campaign stays locked for users until its last email is out", () => {
  const locked = ({ campaignId }: { campaignId: string }) =>
    assertCampaignEditable(rep, campaignId).then(() => false, (e) => e instanceof CampaignLockedError);

  it.each([
    ["sent now", "sending", campaignSendNow],
    ["scheduled", "scheduled", campaignScheduleSend],
  ])("%s: while a follow-up waits, and until its emails are out", async (_name, status, job) => {
    const seeded = await seedCampaign(status, [await insertTarget()]);
    const step = () => prismadb.crm_campaign_steps.findUniqueOrThrow({ where: { id: seeded.followUpId } });

    const first = await dispatch(job, { campaignId: seeded.campaignId });
    expect((await step()).scheduled_at!.getTime()).toBeGreaterThan(Date.now() + 2.9 * 86_400_000);
    await runSends(first);
    expect((await campaignState(seeded.campaignId)).status).toBe("sent");
    expect(await locked(seeded)).toBe(true);

    const second = await followUp(seeded);
    expect(await locked(seeded)).toBe(true);
    await runSends(second);
    expect(await locked(seeded)).toBe(false);
    expect((await step()).sent_at).toBeInstanceOf(Date);
  });

  it.each([
    ["send now", "sending", campaignSendNow],
    ["a scheduled send", "scheduled", campaignScheduleSend],
  ])("%s locks it before the first email can finish the campaign", async (_name, status, job) => {
    const seeded = await seedCampaign(status, [await insertTarget()]);
    const step = fakeStep();
    step.sendEvent.mockImplementation(async (_name, events) => runSends(events.filter((e) => e.name === "campaigns/send-step")) as never);
    const check = jest.fn();
    const run = step.run.getMockImplementation()!;
    step.run.mockImplementation(async (name, fn) => { check(await locked(seeded)); return run(name, fn) as never; });
    await (job as unknown as Handler)({ event: { data: { campaignId: seeded.campaignId, scheduledAt: new Date().toISOString() } }, step });
    expect((await campaignState(seeded.campaignId)).status).toBe("sent");
    expect(check.mock.calls.flat()).not.toContain(false);
  });

  it("opens when the follow-up finds nobody to mail", async () => {
    const target = await insertTarget();
    const seeded = await seedCampaign("sending", [target]);
    await runJob(campaignSendNow, { campaignId: seeded.campaignId });
    await deleteTarget(boss, target.id);
    expect(await locked(seeded)).toBe(true);
    expect(await followUp(seeded)).toEqual([]);
    expect(await locked(seeded)).toBe(false);
  });

  it("is locked again when a resume dispatches a follow-up that already ran", async () => {
    const seeded = await seedCampaign("sending", [await insertTarget()]);
    await runJob(campaignSendNow, { campaignId: seeded.campaignId });
    await runSends(await followUp(seeded));
    expect(await locked(seeded)).toBe(false);
    await resume(seeded.campaignId);
    expect((await campaignState(seeded.campaignId)).status).toBe("sent");
    expect(await locked(seeded)).toBe(true);
  });

  describe("when the follow-up job fails for good", () => {
    const fail = ({ campaignId, followUpId }: { campaignId: string; followUpId: string }) =>
      (campaignProcessFollowUp as unknown as { config: { onFailure: (ctx: object) => Promise<unknown> } }).config.onFailure({
        event: { data: { event: { data: { campaignId, stepId: followUpId } } } }, error: new Error("down"), step: fakeStep(),
      });
    const firstEmailOut = async () => {
      const seeded = await seedCampaign("sending", [await insertTarget()]);
      await runJob(campaignSendNow, { campaignId: seeded.campaignId });
      return seeded;
    };

    it("opens the campaign when no email was created, and does not show the follow-up as sent", async () => {
      const seeded = await firstEmailOut();
      expect(await locked(seeded)).toBe(true);
      await fail(seeded);
      expect(await locked(seeded)).toBe(false);
      expect(await prismadb.crm_campaign_steps.findUniqueOrThrow({ where: { id: seeded.followUpId } })).toMatchObject({ scheduled_at: null, sent_at: null });
    });

    it.each(["queued", "sending"])("stays locked while one of its emails is %s", async (status) => {
      const seeded = await firstEmailOut();
      const [event] = await followUp(seeded);
      await prismadb.crm_campaign_steps.update({ where: { id: seeded.followUpId }, data: { sent_at: null } });
      const where = { id: event.data.sendId as string };
      await prismadb.crm_campaign_sends.update({ where, data: { status } });
      await fail(seeded);
      expect(await locked(seeded)).toBe(true);
      await prismadb.crm_campaign_sends.update({ where, data: { status: "unknown" } });
      expect(await locked(seeded)).toBe(false);
    });
  });

  describe("the migration for old campaigns", () => {
    const at = (daysAgo: number | null) => (daysAgo === null ? null : new Date(Date.now() - daysAgo * 86_400_000));
    type Old = { campaignId: string; followUpId: string };
    // The follow-up is due three days after the first email.
    const old = async (status: string, sent: number | null, stepDue: number | null, send?: { status: string; sent: number | null }) => {
      const target = await insertTarget();
      const seeded = await seedCampaign(status, [target]);
      await prismadb.crm_campaigns.update({ where: { id: seeded.campaignId }, data: { sent_at: at(sent) } });
      await prismadb.crm_campaign_steps.update({ where: { id: seeded.followUpId }, data: { scheduled_at: at(stepDue) } });
      if (send) await followUpSend(seeded, target, send);
      return seeded;
    };
    const followUpSend = ({ campaignId, followUpId }: Old, target: { id: string; email: string }, send: { status: string; sent: number | null }) =>
      prismadb.crm_campaign_sends.create({
        data: { campaign_id: campaignId, step_id: followUpId, target_id: target.id, email: target.email, status: send.status, sent_at: at(send.sent) },
      });
    const sql = () => fs.readFileSync("prisma/migrations/20261214120000_campaign_follow_up_dates/migration.sql", "utf8");
    // Other suites use the same database, so only these campaigns.
    const migrate = async (...olds: Old[]) => {
      const scoped = sql().replace('WHERE s."order" > 0', `WHERE c."id" IN (${olds.map((c) => `'${c.campaignId}'`)}) AND s."order" > 0`);
      expect(scoped).not.toBe(sql());
      await prismadb.$executeRawUnsafe(scoped);
    };
    const dates = ({ followUpId }: Old) =>
      prismadb.crm_campaign_steps.findUniqueOrThrow({ where: { id: followUpId }, select: { scheduled_at: true, sent_at: true } });
    const dueIn = async (seeded: Old) => ((await dates(seeded)).scheduled_at!.getTime() - Date.now()) / 86_400_000;

    it.each<[string, Parameters<typeof old>, number | null]>([
      ["without a date", ["sent", 1, null], 2],
      ["with the wizard's date, sent early", ["sent", 1, -5], 5],
      ["with the wizard's date, resumed later", ["sent", 1, 10], 2],
      ["that ran before a resume and waits again", ["sent", 1, 4, { status: "sent", sent: 4 }], 2],
      ["of a campaign that is still sending", ["sending", null, null], 3],
    ])("locks a waiting follow-up %s", async (_name, args, due) => {
      const seeded = await old(...args);
      await migrate(seeded);
      expect(await dueIn(seeded)).toBeCloseTo(due!, 1);
      await prismadb.crm_campaigns.update({ where: { id: seeded.campaignId }, data: { status: "sent" } });
      expect(await locked(seeded)).toBe(true);
    });

    it.each<[string, Parameters<typeof old>, boolean]>([
      ["it was due long ago", ["sent", 10, 7], false],
      ["it was due long ago and has no date", ["sent", 10, null], false],
      ["its emails went out", ["sent", 1, null, { status: "sent", sent: 0.5 }], false],
      ["its emails are still queued", ["sent", 10, 7, { status: "queued", sent: null }], true],
      ["nothing says when it would be due", ["sent", null, null], false],
    ])("a follow-up when %s", async (_name, args, stays) => {
      const seeded = await old(...args);
      await migrate(seeded);
      expect(await locked(seeded)).toBe(stays);
    });

    it("leaves a follow-up without a date when nothing says when it would be due", async () => {
      const seeded = await old("sent", null, null);
      await migrate(seeded);
      expect(await dates(seeded)).toEqual({ scheduled_at: null, sent_at: null });
    });

    it("changes nothing when it runs again", async () => {
      const olds = [
        await old("sent", 1, null), await old("sent", 1, -5), await old("sent", 1, 10), await old("sent", 10, 7), await old("sent", 10, null),
        await old("sent", 1, null, { status: "sent", sent: 0.5 }), await old("sent", null, null), await old("sent", null, -2),
        await old("sending", null, null), await old("sending", null, 1), await old("no_recipients", 1, null),
      ];
      await migrate(...olds);
      const first = await Promise.all(olds.map(dates));
      await migrate(...olds);
      expect(await Promise.all(olds.map(dates))).toEqual(first);
    });

    it("corrects, when run again, what an old container did after the first run", async () => {
      const target = await insertTarget();
      const ran = await old("sent", 1, null), foundNobody = await old("sent", 1, null), dispatched = await old("draft", null, null);
      const stillWaiting = await old("sent", 1, null);
      const all = [ran, foundNobody, dispatched, stillWaiting];
      await migrate(...all);
      // Old code writes no dates on the step.
      await followUpSend(ran, target, { status: "sent", sent: 0 });
      await prismadb.crm_campaigns.update({ where: { id: foundNobody.campaignId }, data: { sent_at: at(4) } });
      await prismadb.crm_campaign_steps.update({ where: { id: foundNobody.followUpId }, data: { scheduled_at: at(1) } });
      await prismadb.crm_campaigns.update({ where: { id: dispatched.campaignId }, data: { status: "sent", sent_at: at(0) } });
      expect(await Promise.all(all.map(locked))).toEqual([true, true, false, true]);

      await migrate(...all);

      expect(await Promise.all(all.map(locked))).toEqual([false, false, true, true]);
    });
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

  it("is withheld when its target is archived, also if a live target has the address; a resume mails that one once", async () => {
    const archived = await insertTarget(address(), { first_name: "Old" });
    const { campaignId } = await seedCampaign("sending", [archived]);
    const queued = await dispatch(campaignSendNow, { campaignId });
    const live = await insertTarget(archived.email, { first_name: "New" });
    await insertList(campaignId, [live.id]);
    await deleteTarget(boss, archived.id);

    await runSends(queued);
    expect(mailedTo()).toEqual([]);
    expect(await sendsOf(campaignId)).toMatchObject([{ target_id: archived.id, status: "skipped" }]);

    await resume(campaignId);
    await resume(campaignId);
    expect(mailedTo()).toEqual([archived.email]);
    expect(mockResendSend.mock.calls[0][0].html).toBe("<p>Hi New</p>");
  });

  it("that failed stays failed when its target is archived or opts out before the retry", async () => {
    const [archived, optedOut] = [await insertTarget(), await insertTarget()];
    const { campaignId } = await seedCampaign("sending", [archived, optedOut]);
    mockResendSend.mockResolvedValue(refusal);
    await runJob(campaignSendNow, { campaignId });
    mockResendSend.mockClear();
    await deleteTarget(boss, archived.id);
    await prismadb.crm_Targets.update({ where: { id: optedOut.id }, data: { do_not_email: true } });

    await resume(campaignId);

    expect(mailedTo()).toEqual([]);
    expect(await sendsOf(campaignId)).toMatchObject([
      { status: "failed", error_message: "refused" },
      { status: "failed", error_message: "refused" },
    ]);
  });

  it("a second run never changes a send another run is mailing or has mailed", async () => {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [target]);
    const [event] = await dispatch(campaignSendNow, { campaignId });
    for (const status of ["sending", "sent", "unknown"]) {
      await prismadb.crm_campaign_sends.updateMany({ where: { campaign_id: campaignId }, data: { status } });
      await runSends([event]);
      expect(await sendsOf(campaignId)).toMatchObject([{ status }]);
    }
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

  it("does not go to another target with the address of an archived one", async () => {
    const email = address();
    const seeded = await firstEmailSent([await insertTarget(email), await insertTarget(email)]);
    const [{ target_id: mailedId }] = await sendsOf(seeded.campaignId);
    await deleteTarget(boss, mailedId);

    await runSends(await followUp(seeded));

    expect(mailedTo()).toEqual([]);
  });

  it("goes out from a run that read its recipients before the step changed its result", async () => {
    const seeded = await firstEmailSent([await insertTarget()]);
    const step = fakeStep();
    const run = step.run.getMockImplementation()!;
    step.run.mockImplementation(async (name, fn) =>
      name === "filter-recipients" ? ([{ target_id: "old", email: "old@x.test" }] as never) : run(name, fn));

    await (campaignProcessFollowUp as unknown as Handler)({
      event: { data: { campaignId: seeded.campaignId, stepId: seeded.followUpId, scheduledAt: new Date().toISOString() } }, step,
    });

    expect(step.sendEvent.mock.calls[0][1]).toHaveLength(1);
  });

  // With delay_days 0 it runs before the first email is out, and again on every resume.
  it("goes to an address once, also when its target is archived and the campaign is resumed midway", async () => {
    const [target, late] = [await insertTarget(), await insertTarget()];
    const seeded = await seedCampaign("sending", [target, late]);
    const queued = await dispatch(campaignSendNow, { campaignId: seeded.campaignId });
    expect(await followUp(seeded)).toEqual([]);
    const first = await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: seeded.campaignId, target_id: target.id } });
    await runSends(queued.filter((e) => e.data.sendId === first.id));
    await runSends(await followUp(seeded));
    expect(mailedTo()).toEqual([target.email, target.email]);

    // Paused while the first email still waits for `late`; a live target takes over the address.
    await insertList(seeded.campaignId, [(await insertTarget(target.email)).id]);
    await deleteTarget(boss, target.id);
    await resume(seeded.campaignId);
    await runSends(await followUp(seeded));
    await restoreTarget(boss, target.id);
    await resume(seeded.campaignId);
    await runSends(await followUp(seeded));

    expect(mailedTo()).toEqual([target.email, target.email, late.email, late.email].sort());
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

  describe("when two targets of one address both have a send", () => {
    /** The send of `first` was withheld, then the live `second` got one. */
    async function twoSends() {
      const first = await insertTarget();
      const { campaignId } = await seedCampaign("sending", [first]);
      const queued = await dispatch(campaignSendNow, { campaignId });
      await deleteTarget(boss, first.id);
      await runSends(queued);
      const second = await insertTarget(first.email);
      await insertList(campaignId, [second.id]);
      await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "sending" } });
      const both = await dispatch(campaignSendNow, { campaignId });
      expect(both).toHaveLength(2);
      await restoreTarget(boss, first.id);
      return { campaignId, email: first.email, second, both };
    }

    it.each([["in this order", false], ["in the other order", true]])("only one is mailed, %s", async (_name, reverse) => {
      const { campaignId, email, both } = await twoSends();

      await runSends(reverse ? [...both].reverse() : both);
      await resume(campaignId);

      expect(mailedTo()).toEqual([email]);
      expect((await sendsOf(campaignId)).map((s) => s.status).sort()).toEqual(["sent", "skipped"]);
      expect((await campaignState(campaignId)).status).toBe("sent");
    });

    it("only one is mailed when both run at once", async () => {
      const { email, both } = await twoSends();
      let waiting = 0;
      let open = () => {};
      const gate = new Promise<void>((resolve) => (open = resolve));

      await Promise.all(both.map((event) => {
        const step = fakeStep();
        const run = step.run.getMockImplementation()!;
        step.run.mockImplementation(async (name, fn) => {
          if (name === "claim-send") {
            if (++waiting === both.length) open();
            await gate;
          }
          return run(name, fn);
        });
        return runSend(event, step);
      }));

      expect(mailedTo()).toEqual([email]);
    });

    it("the other target gets nothing after the mailed one is archived", async () => {
      const { campaignId, email, second, both } = await twoSends();
      await runSends([...both].reverse());
      await deleteTarget(boss, second.id);

      await resume(campaignId);

      expect(mailedTo()).toEqual([email]);
    });
  });
});

describe("when the mail provider gives no answer", () => {
  const lost = async () => { throw new Error("socket hang up"); };
  const unanswered = { data: null, error: { name: "application_error", statusCode: null, message: "Unable to fetch data." } };

  async function queuedSend() {
    const target = await insertTarget();
    const { campaignId } = await seedCampaign("sending", [target]);
    const [event] = await dispatch(campaignSendNow, { campaignId });
    return { target, campaignId, event };
  }

  it("the retry repeats the same request", async () => {
    const { target, campaignId, event } = await queuedSend();
    const step = memoStep();
    mockResendSend.mockImplementationOnce(lost);
    await expect(runSend(event, step)).rejects.toThrow("socket hang up");
    await prismadb.crm_Targets.update({ where: { id: target.id }, data: { first_name: "Changed" } });

    await runSend(event, step);

    expect(mockResendSend).toHaveBeenCalledTimes(2);
    expect(mockResendSend.mock.calls[1]).toEqual(mockResendSend.mock.calls[0]);
    expect(await sendsOf(campaignId)).toMatchObject([{ status: "sent" }]);
  });

  it.each([
    ["is archived", (id: string) => deleteTarget(boss, id)],
    ["opts out", (id: string) => prismadb.crm_Targets.update({ where: { id }, data: { do_not_email: true } })],
  ])("there is no retry to a target that %s meanwhile; the send ends as unknown", async (_name, change) => {
    const { target, campaignId, event } = await queuedSend();
    const step = memoStep();
    mockResendSend.mockImplementationOnce(lost);
    await expect(runSend(event, step)).rejects.toThrow("socket hang up");
    await change(target.id);

    await runSend(event, step);

    expect(mockResendSend).toHaveBeenCalledTimes(1);
    expect(await sendsOf(campaignId)).toMatchObject([{ status: "unknown" }]);
    expect((await campaignState(campaignId)).status).toBe("sent");
  });

  it.each([
    ["a lost connection", "The email could not be sent", lost],
    ["the provider's client reporting no response", unanswered.error.message, async () => unanswered],
    ["a server error", unanswered.error.message, async () => ({ data: null, error: { ...unanswered.error, statusCode: 502 } })],
    ["a key already used for another request", "key used", async () => ({
      data: null, error: { name: "invalid_idempotent_request", statusCode: 409, message: "key used" },
    })],
  ])("%s ends as unknown, which a resume does not mail again", async (_name, stored, answer) => {
    const { target, campaignId, event } = await queuedSend();
    mockResendSend.mockImplementation(answer);
    const thrown = await runSend(event, memoStep()).then(() => null, (e: Error) => e);
    await giveUp(event, thrown!.message);

    expect(await sendsOf(campaignId)).toMatchObject([{ status: "unknown", error_message: stored }]);
    expect((await campaignState(campaignId)).status).toBe("sent");
    mockResendSend.mockClear();
    await deleteTarget(boss, target.id);
    await resume(campaignId);
    await insertList(campaignId, [(await insertTarget(target.email)).id]);
    await resume(campaignId);

    expect(mailedTo()).toEqual([]);
    expect((await sendsOf(campaignId)).map((s) => s.status)).toEqual(["unknown"]);
    expect((await getCampaign(campaignId))?.recipients).toBe(1);
  });

  it("a refusal on the retry does not make the first attempt a failure", async () => {
    const { campaignId, event } = await queuedSend();
    const step = memoStep();
    mockResendSend.mockImplementationOnce(lost).mockResolvedValue(refusal);
    await expect(runSend(event, step)).rejects.toThrow("socket hang up");
    await expect(runSend(event, step)).rejects.toThrow("refused");
    await giveUp(event);

    expect(await sendsOf(campaignId)).toMatchObject([{ status: "unknown" }]);
  });

  it("campaigns_resume turns a send whose run died after the request into unknown, and frees one that made none", async () => {
    const [asked, notAsked] = [await queuedSend(), await queuedSend()];
    mockResendSend.mockImplementation(lost);
    await expect(runSend(asked.event, fakeStep())).rejects.toThrow();
    await prismadb.crm_campaign_sends.updateMany({ where: { campaign_id: notAsked.campaignId }, data: { status: "sending" } });
    for (const { campaignId } of [asked, notAsked]) {
      await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "paused" } });
      await callTool("campaigns_resume", { id: campaignId });
    }

    expect(await sendsOf(asked.campaignId)).toMatchObject([{ status: "unknown" }]);
    expect(await sendsOf(notAsked.campaignId)).toMatchObject([{ status: "queued" }]);
  });

  it("a run that fails before the request leaves a send that can be retried, and checks the target again", async () => {
    const { target, campaignId, event } = await queuedSend();
    (renderCampaignEmail as jest.Mock).mockRejectedValueOnce(new Error("render")).mockRejectedValueOnce(new Error("render"));
    await expect(runSend(event, memoStep())).rejects.toThrow("render");
    await giveUp(event, "render");
    expect(await sendsOf(campaignId)).toMatchObject([{ status: "failed", error_message: "The email could not be sent" }]);

    await prismadb.crm_campaign_sends.updateMany({ where: { campaign_id: campaignId }, data: { status: "queued" } });
    const step = memoStep();
    await expect(runSend(event, step)).rejects.toThrow("render");
    await deleteTarget(boss, target.id);
    await runSend(event, step);

    expect(mockResendSend).not.toHaveBeenCalled();
    expect(await sendsOf(campaignId)).toMatchObject([{ status: "skipped" }]);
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
  async function shownFor(campaignId: string) {
    const inTable = (await getCampaigns()).find((c) => c.id === campaignId)?.recipients;
    const page = await getCampaign(campaignId);
    expect(page?.recipients).toBe(inTable);
    // Its table lists the same people, once their sends exist.
    if (page?.sends.length) expect(page.sends).toHaveLength(inTable as number);
    const user = (await getSession())!.user as unknown as typeof boss;
    const listed = (await callTool("campaigns_list", { limit: 100, offset: 0 }, user)) as unknown as Array<{ id: string; recipients: number }>;
    expect(listed.find((c) => c.id === campaignId)?.recipients).toBe(inTable);
    expect((await callTool("campaigns_get", { id: campaignId }, user)).recipients).toBe(inTable);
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

  it("is the number mailed: in the wizard, on a scheduled campaign, while it is queued and after", async () => {
    const { campaignId, lists, mailable } = await mixedLists("scheduled");
    const shown = [await countRecipients(lists), await shownFor(campaignId)];
    const queued = await dispatch(campaignScheduleSend, { campaignId });
    shown.push(await shownFor(campaignId));

    await runSends(queued);
    shown.push(await shownFor(campaignId));

    expect(mailedTo()).toEqual(mailable);
    expect(shown).toEqual([2, 2, 2, 2]);
    expect((await sendsOf(campaignId)).map((s) => s.status).sort()).toEqual(["sent", "sent", "skipped"]);
  });

  it("orders the report's top campaigns by the emails that were not withheld", async () => {
    const period = { dateFrom: new Date("2001-01-01"), dateTo: new Date("2001-12-31") };
    const seedSends = async (statuses: string[]) => {
      const { campaignId } = await seedCampaign("sent", []);
      await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { template_id: templateId, created_on: new Date("2001-06-01") } });
      const step = await prismadb.crm_campaign_steps.findFirstOrThrow({ where: { campaign_id: campaignId, order: 0 } });
      for (const status of statuses) {
        const { id, email } = await insertTarget();
        await prismadb.crm_campaign_sends.create({ data: { campaign_id: campaignId, step_id: step.id, target_id: id, email, status } });
      }
    };
    for (let i = 0; i < 10; i++) await seedSends(["skipped", "skipped", "skipped"]);
    await seedSends(["sent", "unknown"]);

    expect((await getTopTemplates(period)).map((c) => c.Number)).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect((await getCampaignROI(period)).map((c) => c.Number).sort()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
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
    expect(await callTool("campaigns_get_stats", { id: campaignId })).toMatchObject({ total: 1, sent: 1, failed: 0, unknown: 0 });
  });

  it("stays the number of people after a follow-up", async () => {
    const seeded = await seedCampaign("sending", [await insertTarget(), await insertTarget()]);
    await runJob(campaignSendNow, { campaignId: seeded.campaignId });
    await runSends(await followUp(seeded));

    const page = await getCampaign(seeded.campaignId);
    expect([page?.recipients, page?.sends.length]).toEqual([2, 4]);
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

describe("an address that unsubscribed from an earlier campaign", () => {
  /** A campaign of the rep to a new target with that address, and one to an address that did not unsubscribe. */
  async function twinCampaigns(withOthers: boolean) {
    const gone = await insertTarget();
    const earlier = await seedCampaign("sending", [gone]);
    await runJob(campaignSendNow, { campaignId: earlier.campaignId });
    await prismadb.crm_campaign_sends.updateMany({ where: { campaign_id: earlier.campaignId }, data: { unsubscribed_at: new Date() } });
    mockResendSend.mockClear();
    const seed = async (email: string) => {
      const targets = [await insertTarget(email), ...(withOthers ? [await insertTarget(address("other"))] : [])];
      const seeded = await seedCampaign("draft", targets);
      await prismadb.crm_TargetLists.update({ where: { id: seeded.lists[0] }, data: { created_by: rep.id } });
      await prismadb.crm_campaigns.update({ where: { id: seeded.campaignId }, data: { created_by: rep.id, scheduled_at: new Date() } });
      return { ...seeded, targets };
    };
    return { unsubscribed: await seed(gone.email), normal: await seed(address()) };
  }
  type Seeded = Awaited<ReturnType<typeof twinCampaigns>>["normal"];

  /** Everything the app and MCP tell this user about the campaign, without ids, dates and addresses. */
  async function toldTo(user: { id: string; role: "user" | "manager" }, { campaignId, lists }: Seeded) {
    (getSession as jest.Mock).mockResolvedValue({ user });
    const period = { dateFrom: new Date(Date.now() - 3_600_000), dateTo: new Date(Date.now() + 3_600_000) };
    const scope = { ...getReportScope(user), campaign: { id: campaignId } };
    const found = (rows: unknown) => (rows as Array<{ id: string }>).filter((c) => c.id === campaignId);
    const filtered = [];
    for (const status of ["sending", "sent", "no_recipients"]) {
      filtered.push(found(await getCampaigns({ status })), found(await callTool("campaigns_list", { status, limit: 100, offset: 0 }, user)));
    }
    const told = {
      wizard: await countRecipients(lists),
      page: await getCampaign(campaignId),
      table: found(await getCampaigns()),
      mcp: [
        found(await callTool("campaigns_list", { limit: 100, offset: 0 }, user)),
        await callTool("campaigns_get", { id: campaignId }, user),
        await callTool("campaigns_get_stats", { id: campaignId }, user),
      ],
      filtered,
      reports: [await getCampaignPerformance(period, scope), await getCampaignROI(period, scope), await getTopTemplates(period, scope)],
      sentInPeriod: (await getDashboardKPIs(period, "EUR", scope)).find((k) => k.label === "campaignsSent")?.value,
    };
    return JSON.parse(
      JSON.stringify(told)
        .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id")
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "date")
        .replace(/[a-z]+-[0-9a-f]{6}@/g, "address@")
    );
  }

  it.each([["its only recipient", false], ["one of several", true]])(
    "as %s: a user sees a campaign that differs in nothing from one whose email was refused", async (_name, withOthers) => {
      const { unsubscribed, normal } = await twinCampaigns(withOthers);
      const people = withOthers ? 2 : 1;
      const bothTold = async () => {
        const of = await toldTo(rep, unsubscribed);
        expect(of).toEqual(await toldTo(rep, normal));
        expect([of.page.recipients, of.wizard]).toEqual([people, people]);
        return of;
      };
      await bothTold();

      mockResendSend.mockImplementation(async ({ to }) => (to === normal.targets[0].email ? refusal : { data: { id: randomUUID() }, error: null }));
      for (const { campaignId } of [unsubscribed, normal]) {
        await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "sending" } });
        await runJob(campaignSendNow, { campaignId });
      }
      for (const seeded of [unsubscribed, normal]) await runSends(await followUp(seeded));
      const { page, mcp } = await bothTold();

      expect(page).toMatchObject({ status: "sent", sent_at: "date" });
      expect(page.sends.map((s: { status: string }) => s.status).sort()).toEqual(withOthers ? ["failed", "sent", "sent"] : ["failed"]);
      const sent = withOthers ? 2 : 0;
      expect(mcp[2]).toEqual({ total: 1 + sent, sent, delivered: 0, bounced: 0, failed: 1, unknown: 0, opened: 0, clicked: 0, unsubscribed: 0 });

      const refused = async (campaignId: string) =>
        callTool("campaigns_pause", { id: campaignId }, rep).then(() => "", (e: Error) => e.message);
      expect(await refused(unsubscribed.campaignId)).toBe(await refused(normal.campaignId));
      expect((await callTool("campaigns_update", { id: unsubscribed.campaignId, description: "x" }, rep)).status).toBe("sent");
    });

  it.each([["its only recipient", false, "no_recipients"], ["one of several", true, "sent"]])(
    "as %s: a manager sees the same number before and after, and no failure", async (_name, withOthers, status) => {
      const { unsubscribed } = await twinCampaigns(withOthers);
      const { campaignId } = unsubscribed;
      const before = await toldTo(boss, unsubscribed);
      await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { status: "sending" } });
      await runJob(campaignSendNow, { campaignId });
      const after = await toldTo(boss, unsubscribed);

      const people = withOthers ? 1 : 0;
      expect(mailedTo()).toHaveLength(people);
      expect([before.wizard, before.page.recipients, after.page.recipients, after.page.sends.length]).toEqual(Array(4).fill(people));
      expect(after.page).toMatchObject({ status, sent_at: withOthers ? "date" : null });
      expect(after.mcp[2]).toMatchObject({ total: people, sent: people, failed: 0 });
    });
});

describe("a campaign with no recipients left ends without being reported as sent", () => {
  const NOBODY = { status: "no_recipients", sent_at: expect.any(Date) };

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
