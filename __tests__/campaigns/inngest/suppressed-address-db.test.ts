/**
 * An address that unsubscribed gets no campaign email again, however its target
 * row came about. DB-backed (CI integration job): the real unsubscribe route,
 * target writes and Inngest handlers against Postgres, with Resend and the email
 * renderer mocked.
 */
jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn(async () => ({})), createFunction: jest.fn((_config: object, handler: object) => handler) },
}));

jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));

const mockResendSend = jest.fn();
jest.mock("@/lib/resend", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ emails: { send: mockResendSend } })),
}));
jest.mock("@/lib/campaigns/render-email", () => ({
  renderCampaignEmail: jest.fn(async () => "<html>rendered</html>"),
}));

import { createHmac, randomBytes, randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { getCampaign } from "@/actions/campaigns/get-campaign";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { GET as unsubscribe } from "@/app/api/campaigns/unsubscribe/route";
import { POST as resendWebhook } from "@/app/api/campaigns/webhooks/resend/route";
import { campaignProcessFollowUp } from "@/inngest/functions/campaigns/process-follow-up";
import { campaignScheduleSend } from "@/inngest/functions/campaigns/schedule-send";
import { campaignSendNow } from "@/inngest/functions/campaigns/send-now";
import { campaignSendStep } from "@/inngest/functions/campaigns/send-step";
import { upsertCalendarEvent } from "@/lib/crm/calendar/sync";
import { createTarget, deleteTarget, restoreTarget, updateTarget } from "@/lib/crm/targets/service";
import { crmTargetTools } from "@/lib/mcp/tools/crm-targets";

type Handler = (ctx: { event: { data: Record<string, unknown> }; step: unknown }) => Promise<unknown>;
type Dispatched = Array<{ name: string; data: Record<string, unknown> }>;

const tag = randomUUID().slice(0, 8);
const domain = `sa-${tag}.test`;
const user = { id: randomUUID(), role: "user" as const };
const templateId = randomUUID();
const campaignIds: string[] = [];
const listIds: string[] = [];

const address = (name = "jane_doe") => `${name}-${randomUUID().slice(0, 6)}@${domain}`;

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

/** Runs a campaign job and every send-step it fans out, as Inngest would. */
async function runJob(job: unknown, data: Record<string, unknown>) {
  const step = fakeStep();
  await (job as Handler)({ event: { data }, step });
  const sends = step.sendEvent.mock.calls.flatMap(([, events]) => events).filter((e) => e.name === "campaigns/send-step");
  for (const event of sends) await (campaignSendStep as unknown as Handler)({ event, step: fakeStep() });
}

async function seedCampaign(targetIds: string[], status = "sending") {
  const campaignId = randomUUID();
  const listId = randomUUID();
  campaignIds.push(campaignId);
  listIds.push(listId);
  await prismadb.crm_campaigns.create({ data: { id: campaignId, v: 0, name: `sa-${tag}`, status } });
  await prismadb.crm_campaign_steps.create({ data: { campaign_id: campaignId, order: 0, template_id: templateId, subject: "Hi" } });
  await prismadb.crm_TargetLists.create({
    data: {
      id: listId,
      name: `sa-${tag}`,
      targets: { create: targetIds.map((target_id) => ({ target_id })) },
      campaign_lists: { create: { campaign_id: campaignId } },
    },
  });
  return campaignId;
}

/** Sends a new campaign to these targets and returns the addresses that were mailed. */
async function mailed(targetIds: string[], job: unknown = campaignSendNow) {
  const campaignId = await seedCampaign(targetIds, job === campaignScheduleSend ? "scheduled" : "sending");
  mockResendSend.mockClear();
  await runJob(job, { campaignId, scheduledAt: new Date().toISOString() });
  return { campaignId, to: mockResendSend.mock.calls.map(([mail]) => mail.to as string) };
}

const insertTarget = (email: string) =>
  prismadb.crm_Targets.create({ data: { last_name: "Doe", email, created_by: user.id } });

async function clickUnsubscribe(where: { campaign_id: string; target_id: string }) {
  const send = await prismadb.crm_campaign_sends.findFirstOrThrow({ where });
  const res = await unsubscribe(new NextRequest(`http://localhost/api/campaigns/unsubscribe?token=${send.unsubscribe_token}`));
  expect(res.status).toBe(200);
}

/** A target that got a campaign email and clicked its unsubscribe link. */
async function unsubscribedTarget(email: string) {
  const target = await insertTarget(email);
  const { campaignId, to } = await mailed([target.id]);
  expect(to).toEqual([email]);
  await clickUnsubscribe({ campaign_id: campaignId, target_id: target.id });
  return target;
}

beforeAll(async () => {
  await prismadb.users.create({
    data: { id: user.id, email: `rep@${domain}`, name: `rep-${tag}`, role: "user", userStatus: "ACTIVE" },
  });
  await prismadb.crm_campaign_templates.create({
    data: { id: templateId, name: `sa-${tag}`, content_html: "<p>Hi</p>", content_json: {} },
  });
});

beforeEach(() => {
  mockResendSend.mockReset();
  mockResendSend.mockImplementation(async () => ({ data: { id: `resend-${randomUUID()}` }, error: null }));
});

afterAll(async () => {
  await prismadb.crm_campaign_sends.deleteMany({ where: { campaign_id: { in: campaignIds } } });
  await prismadb.crm_campaigns.deleteMany({ where: { id: { in: campaignIds } } });
  await prismadb.crm_TargetLists.deleteMany({ where: { id: { in: listIds } } });
  await prismadb.crm_CalendarEvents.deleteMany({ where: { externalId: { startsWith: `sa-${tag}` } } });
  await prismadb.crm_Activities.deleteMany({ where: { title: `sa-${tag}` } });
  await prismadb.crm_AuditLog.deleteMany({ where: { userId: user.id } });
  await prismadb.crm_Targets.deleteMany({ where: { email: { contains: domain, mode: "insensitive" } } });
  await prismadb.crm_campaign_templates.deleteMany({ where: { id: templateId } });
  await prismadb.users.delete({ where: { id: user.id } });
  await prismadb.$disconnect();
});

describe("a campaign email reported as spam", () => {
  const newSecret = () => `whsec_${randomBytes(24).toString("base64")}`;
  const SECRET = newSecret();
  beforeAll(() => { process.env.RESEND_WEBHOOK_SECRET = SECRET; });
  afterAll(() => { delete process.env.RESEND_WEBHOOK_SECRET; });

  // As in Resend's docs: email_id is the id of the send, message_id the mail's header.
  async function complain(emailId: string, secret = SECRET) {
    const body = JSON.stringify({
      type: "email.complained", created_at: "2026-12-14T10:00:00.000Z",
      data: { email_id: emailId, message_id: "<x@mail.test>", created_at: "2026-12-14T09:00:00.000Z", to: ["x@mail.test"] },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`msg_1.${ts}.${body}`).digest("base64");
    const headers = { "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": `v1,${sig}` };
    return (await resendWebhook(new NextRequest("http://localhost/api/campaigns/webhooks/resend", { method: "POST", headers, body }))).status;
  }
  const state = async (campaign_id: string) => ({
    send: await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id } }),
    targets: await prismadb.crm_Targets.findMany({
      where: { email: { contains: domain } }, select: { id: true, do_not_email: true, do_not_email_at: true }, orderBy: { id: "asc" },
    }),
  });

  it("has the same effect as unsubscribing, also for follow-ups, later campaigns and other targets", async () => {
    const [complained, clicked, other] = [await insertTarget(address()), await insertTarget(address()), await insertTarget(address())];
    const twin = await insertTarget(complained.email!.toUpperCase());
    const { campaignId } = await mailed([complained.id, clicked.id, other.id]);
    const send = await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: campaignId, target_id: complained.id } });

    expect(await complain(send.resend_message_id!)).toBe(200);
    await clickUnsubscribe({ campaign_id: campaignId, target_id: clicked.id });

    const marks = async (target_id: string) => {
      const { status, error_message, unsubscribed_at, target } = await prismadb.crm_campaign_sends.findFirstOrThrow({
        where: { campaign_id: campaignId, target_id }, include: { target: true },
      });
      return { status, error_message, unsubscribed: !!unsubscribed_at, flag: target.do_not_email, at: !!target.do_not_email_at };
    };
    expect(await marks(complained.id)).toEqual({ status: "sent", error_message: null, unsubscribed: true, flag: true, at: true });
    expect(await marks(clicked.id)).toEqual(await marks(complained.id));
    expect(await marks(other.id)).toMatchObject({ unsubscribed: false, flag: false });
    expect((await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: twin.id } })).do_not_email).toBe(true);

    const followUp = await prismadb.crm_campaign_steps.create({
      data: { campaign_id: campaignId, order: 1, template_id: templateId, subject: "Again" },
    });
    mockResendSend.mockClear();
    await runJob(campaignProcessFollowUp, { campaignId, stepId: followUp.id, scheduledAt: new Date().toISOString() });
    expect(mockResendSend.mock.calls.map(([mail]) => mail.to)).toEqual([other.email]);

    const later = await insertTarget(`Jane <${complained.email}>`);
    expect((await mailed([complained.id, twin.id, later.id, other.id])).to).toEqual([other.email]);
  });

  it("changes nothing when it is repeated", async () => {
    const { campaignId } = await mailed([(await insertTarget(address())).id]);
    const { resend_message_id } = (await state(campaignId)).send;
    await complain(resend_message_id!);
    const before = await state(campaignId);

    expect(await complain(resend_message_id!)).toBe(200);

    expect(await state(campaignId)).toEqual(before);
  });

  it("changes nothing for an unknown email id or a wrong signature", async () => {
    const { campaignId } = await mailed([(await insertTarget(address())).id]);
    const before = await state(campaignId);

    expect(await complain(randomUUID())).toBe(200);
    expect(await complain(before.send.resend_message_id!, newSecret())).toBe(401);

    expect(await state(campaignId)).toEqual(before);
  });
});

describe("an unsubscribed address on another target record gets no campaign email", () => {
  const paths: Array<[string, (email: string, original: string) => Promise<string>]> = [
    ["created in the CRM", async (email) => (await createTarget(user, { last_name: "Doe", email })).id],
    ["given to an existing target", async (email) => {
      const other = await insertTarget(address("other"));
      return (await updateTarget(user, other.id, { email })).id;
    }],
    ["created over MCP", async (email) => {
      const tool = crmTargetTools.find((t) => t.name === "crm_create_target")!;
      const result = await (tool.handler as (a: object, id: string, u: object) => Promise<{ data: { id: string } }>)(
        { last_name: "Doe", email }, user.id, user);
      return result.data.id;
    }],
    ["created by a Calendly booking, the old target deleted", async (email, original) => {
      await deleteTarget(user, original);
      const booked = await upsertCalendarEvent({
        source: "calendly", externalId: `sa-${tag}-${randomUUID()}`, title: `sa-${tag}`,
        startAt: new Date("2026-12-20T10:00:00Z"), counterpartyEmails: [email], status: "scheduled",
      });
      expect(booked.action).toBe("created");
      return (await prismadb.crm_Targets.findFirstOrThrow({ where: { email, deletedAt: null } })).id;
    }],
    ["written straight to the table", async (email) => (await insertTarget(email)).id],
    ["in another case", async (email) => (await insertTarget(email.toUpperCase())).id],
    ["with spaces around it", async (email) => (await insertTarget(` ${email} `)).id],
    ["with a display name", async (email) => (await insertTarget(`Jane Doe <${email}>`)).id],
    ["after the original target moved to a new address", async (email, original) => {
      await updateTarget(user, original, { email: address("moved") });
      return (await createTarget(user, { last_name: "Doe", email })).id;
    }],
    ["restored", async (_email, original) => {
      await deleteTarget(user, original);
      return (await restoreTarget(user, original)).id;
    }],
  ];

  it.each(paths)("%s", async (_path, addTarget) => {
    const email = address();
    const original = await unsubscribedTarget(email);
    const targetId = await addTarget(email, original.id);
    const control = await insertTarget(address("control"));

    const { campaignId, to } = await mailed([targetId, control.id]);

    expect(to).toEqual([control.email]);
    // The withheld send must not keep the campaign in "sending".
    expect((await prismadb.crm_campaigns.findUniqueOrThrow({ where: { id: campaignId } })).status).toBe("sent");
  });

  it("holds for a scheduled campaign", async () => {
    const email = address();
    await unsubscribedTarget(email);
    const again = await createTarget(user, { last_name: "Doe", email });
    const control = await insertTarget(address("control"));

    expect((await mailed([again.id, control.id], campaignScheduleSend)).to).toEqual([control.email]);
  });

  it("holds for a follow-up whose first email went out before the unsubscribe", async () => {
    const email = address();
    const first = await insertTarget(email);
    const twin = await insertTarget(` ${email}`); // not matched by the route's own update
    const followed = await mailed([twin.id]);
    const other = await mailed([first.id]);
    await clickUnsubscribe({ campaign_id: other.campaignId, target_id: first.id });
    const followUp = await prismadb.crm_campaign_steps.create({
      data: { campaign_id: followed.campaignId, order: 1, template_id: templateId, subject: "Again", send_to: "all" },
    });
    mockResendSend.mockClear();

    await runJob(campaignProcessFollowUp, { campaignId: followed.campaignId, stepId: followUp.id, scheduledAt: new Date().toISOString() });

    expect(mockResendSend).not.toHaveBeenCalled();
  });

  it("holds when the unsubscribe could not flag the targets", async () => {
    const email = address();
    const target = await insertTarget(email);
    const { campaignId } = await mailed([target.id]);
    jest.spyOn(console, "error").mockImplementationOnce(() => undefined);
    jest.spyOn(prismadb.crm_Targets, "updateMany").mockRejectedValueOnce(new Error("db down"));
    await clickUnsubscribe({ campaign_id: campaignId, target_id: target.id });

    expect((await mailed([target.id])).to).toEqual([]);
  });

  it("holds when the address unsubscribes between two attempts to send", async () => {
    const email = address();
    const target = await insertTarget(email);
    const first = await mailed([target.id]);
    const campaignId = await seedCampaign([target.id]);
    const fanOut = fakeStep();
    await (campaignSendNow as unknown as Handler)({ event: { data: { campaignId } }, step: fanOut });
    const sendStep = fanOut.sendEvent.mock.calls[0][1][0];
    const step = fakeStep();
    const run = step.run.getMockImplementation()!;
    step.run.mockImplementation(async (name, fn) => {
      if (name === "send-email") await clickUnsubscribe({ campaign_id: first.campaignId, target_id: target.id });
      return run(name, fn);
    });
    mockResendSend.mockClear();

    await (campaignSendStep as unknown as Handler)({ event: sendStep, step });

    expect(mockResendSend).not.toHaveBeenCalled();
  });
});

describe("unsubscribing flags only the targets with that address", () => {
  it.each([
    ["_", "a_b"],
    ["%", "%"],
  ])("an address with %s", async (_char, name) => {
    const suffix = `-${randomUUID().slice(0, 6)}@${domain}`;
    const same = await insertTarget(`${name}${suffix}`.toUpperCase());
    const neighbour = await insertTarget(`axb${suffix}`);

    await unsubscribedTarget(`${name}${suffix}`);

    const flagged = async (id: string) => (await prismadb.crm_Targets.findUniqueOrThrow({ where: { id } })).do_not_email;
    expect([await flagged(same.id), await flagged(neighbour.id)]).toEqual([true, false]);
  });
});

it("the campaign page data has no unsubscribe token", async () => {
  const target = await insertTarget(address());
  const { campaignId } = await mailed([target.id]);
  await prismadb.crm_campaigns.update({ where: { id: campaignId }, data: { created_by: user.id } });
  (getSession as jest.Mock).mockResolvedValue({ user });
  const { unsubscribe_token } = await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: campaignId } });

  const campaign = await getCampaign(campaignId);

  expect(campaign?.sends).toHaveLength(1);
  expect(JSON.stringify(campaign)).not.toContain(unsubscribe_token);
});

describe("what stays as it was", () => {
  it("an address that never unsubscribed is mailed, although a flagged target was given it", async () => {
    const original = await unsubscribedTarget(address());
    const moved = address("moved");
    await updateTarget(user, original.id, { email: moved });
    const other = await createTarget(user, { last_name: "Doe", email: moved });

    expect((await mailed([original.id])).to).toEqual([]);
    expect((await mailed([other.id])).to).toEqual([moved]);
  });

  it("a flag set by hand holds for its own target only", async () => {
    const email = address();
    const flagged = await prismadb.crm_Targets.create({ data: { last_name: "Doe", email, do_not_email: true } });
    const other = await createTarget(user, { last_name: "Doe", email });

    expect((await mailed([flagged.id])).to).toEqual([]);
    expect((await mailed([other.id])).to).toEqual([email]);
  });

  it("an address that only looks similar is still mailed", async () => {
    const id = randomUUID().slice(0, 6);
    await unsubscribedTarget(`a_b-${id}@${domain}`);
    const similar = await createTarget(user, { last_name: "Doe", email: `axb-${id}@${domain}` });
    const longer = await createTarget(user, { last_name: "Doe", email: `x.a_b-${id}@${domain}` });

    expect((await mailed([similar.id, longer.id])).to.sort()).toEqual([similar.email, longer.email].sort());
  });

  it("creating or editing a target does not tell that its address unsubscribed", async () => {
    const email = address();
    await unsubscribedTarget(email);

    const created = await createTarget(user, { last_name: "Doe", email });
    const other = await insertTarget(address("other"));
    const updated = await updateTarget(user, other.id, { email });

    expect([created.do_not_email, updated.do_not_email]).toEqual([false, false]);
  });

  it("the withheld send does not say why", async () => {
    const email = address();
    await unsubscribedTarget(email);
    const again = await createTarget(user, { last_name: "Doe", email });
    const { campaignId } = await mailed([again.id]);

    const send = await prismadb.crm_campaign_sends.findFirstOrThrow({ where: { campaign_id: campaignId } });
    expect(send).toMatchObject({ status: "skipped", error_message: null, unsubscribed_at: null, sent_at: null });
    expect((await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: again.id } })).do_not_email).toBe(false);
  });
});
