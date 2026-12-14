/**
 * Scheduling and sending a campaign needs a manager or admin, so scheduling is
 * the approval step. Once a campaign is scheduled or sending, only a manager or
 * admin may change what it sends: the campaign, its steps, the templates it
 * uses and the target lists it sends to (membership and campaign links), until its
 * last follow-up is out. Draft
 * campaigns stay editable by their owner. Every entry point (UI actions and MCP
 * tools) is called for real against Postgres. DB-backed: CI runs it in the
 * integration job.
 *
 * Fixture: user `rep` owns two campaigns, `lock` (scheduled) and `draft`, each
 * with its own template (used by the campaign's steps), target list and steps.
 * `boss` is a manager.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import type { AuthzUser } from "@/lib/authz";
import { updateCampaign } from "@/actions/campaigns/update-campaign";
import { pauseCampaign } from "@/actions/campaigns/pause-campaign";
import { updateTemplate } from "@/actions/campaigns/templates/update-template";
import { addTargetsToList } from "@/actions/crm/target-lists/add-targets-to-list";
import { removeTargetFromList } from "@/actions/crm/target-lists/remove-target-from-list";
import { campaignTools } from "@/lib/mcp/tools/campaigns";
import { crmTargetListTools as targetListTools } from "@/lib/mcp/tools/crm-target-lists";
import { runMcpToolCall } from "@/lib/mcp/run-tool";
import { CAMPAIGN_LOCKED_MESSAGE } from "@/lib/campaigns/approval-lock";
import { updateTarget } from "@/actions/crm/targets/update-target";
import { crmTargetTools } from "@/lib/mcp/tools/crm-targets";
import { PATCH as patchTarget } from "@/app/api/crm/targets/[id]/route";
import { NextRequest } from "next/server";

type Side = "lock" | "draft";
type Who = "rep" | "boss";
const SIDES: Side[] = ["lock", "draft"];
const tag = randomUUID().slice(0, 8);
const U = { rep: randomUUID(), boss: randomUUID() };
const ROLE = { rep: "user", boss: "manager" } as const;
const per = () => ({ lock: randomUUID(), draft: randomUUID() });
const C = per(), TPL = per(), LIST = per(), LIST_X = randomUUID(), STEP = per(), STEP_DEL = per(), FOLLOW_UP = randomUUID();
const TT = per(); // one target in each side's list only
const T = { rmUi: randomUUID(), rmMcp: randomUUID(), addUi: randomUUID(), addMcp: randomUUID() };
const DUE = new Date("2030-01-01T09:00:00Z");
let n = 0;
const next = () => `${tag}-${++n}`;

const ui = (who: Who) => (getSession as jest.Mock).mockResolvedValue({ user: { id: U[who] } });
const mcp = async (tools: unknown[], name: string, args: unknown, who: Who) => {
  const tool = (tools as { name: string; handler: (...a: unknown[]) => unknown }[]).find((t) => t.name === name)!;
  const user: AuthzUser = { id: U[who], role: ROLE[who] };
  const res = await runMcpToolCall(async () => user as never, (u) => tool.handler(args, u.id, u) as never);
  return { refused: !!res.isError, text: res.content[0].text };
};
const uiRefused = (r: unknown) => ({ refused: !!(r && typeof r === "object" && "error" in r), text: JSON.stringify(r) });

beforeAll(async () => {
  await prismadb.users.createMany({
    data: (["rep", "boss"] as const).map((k) => ({
      id: U[k], email: `${k}-${tag}@approval-lock.test`, name: `${k}-${tag}`, role: ROLE[k], userStatus: "ACTIVE",
    })),
  });
  await prismadb.crm_Targets.createMany({
    data: Object.values(T).map((id) => ({ id, last_name: `t-${tag}`, email: `${id}@approval-lock.test`, created_by: U.rep })),
  });
  await prismadb.crm_TargetLists.create({ data: { id: LIST_X, name: `list-x-${tag}`, created_by: U.rep } });
  for (const s of SIDES) {
    await prismadb.crm_campaign_templates.create({
      data: { id: TPL[s], name: `tpl-${tag}`, content_html: "<p>x</p>", content_json: {}, created_by: U.rep },
    });
    await prismadb.crm_campaigns.create({
      data: { id: C[s], v: 0, name: `c-${tag}`, status: s === "lock" ? "scheduled" : "draft", created_by: U.rep },
    });
    await prismadb.crm_campaign_steps.createMany({
      data: [
        { id: STEP[s], campaign_id: C[s], order: 0, template_id: TPL[s], subject: "s0" },
        { id: STEP_DEL[s], campaign_id: C[s], order: 1, template_id: TPL[s], subject: "s1" },
      ],
    });
    await prismadb.crm_TargetLists.create({ data: { id: LIST[s], name: `list-${tag}`, created_by: U.rep } });
    await prismadb.campaignToTargetLists.create({ data: { campaign_id: C[s], target_list_id: LIST[s] } });
    await prismadb.crm_Targets.create({
      data: { id: TT[s], last_name: `tt-${tag}`, email: `tt-${s}-${tag}@approval-lock.test`, company: "co", created_by: U.rep },
    });
    await prismadb.targetsToTargetLists.createMany({
      data: [T.rmUi, T.rmMcp, TT[s]].map((target_id) => ({ target_id, target_list_id: LIST[s] })),
    });
  }
});

afterAll(async () => {
  await prismadb.crm_campaigns.deleteMany({ where: { id: { in: Object.values(C) } } });
  await prismadb.crm_campaign_templates.deleteMany({ where: { id: { in: Object.values(TPL) } } });
  await prismadb.crm_TargetLists.deleteMany({ where: { id: { in: [...Object.values(LIST), LIST_X] } } });
  await prismadb.crm_Targets.deleteMany({ where: { id: { in: [...Object.values(T), ...Object.values(TT)] } } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(U) } } });
  await prismadb.$disconnect();
});

// Everything the campaign on one side would send.
async function snapshot(s: Side) {
  const [campaign, template, steps, members, links, target] = await Promise.all([
    prismadb.crm_campaigns.findUnique({ where: { id: C[s] }, select: { name: true, template_id: true, status: true } }),
    prismadb.crm_campaign_templates.findUnique({ where: { id: TPL[s] }, select: { name: true } }),
    prismadb.crm_campaign_steps.findMany({ where: { campaign_id: C[s] }, select: { id: true, subject: true, order: true }, orderBy: { id: "asc" } }),
    prismadb.targetsToTargetLists.findMany({ where: { target_list_id: LIST[s] }, select: { target_id: true }, orderBy: { target_id: "asc" } }),
    prismadb.campaignToTargetLists.findMany({ where: { campaign_id: C[s] }, select: { target_list_id: true }, orderBy: { target_list_id: "asc" } }),
    prismadb.crm_Targets.findUnique({ where: { id: TT[s] }, select: { email: true, first_name: true, last_name: true, company: true, position: true } }),
  ]);
  return JSON.stringify({ campaign, template, steps, members, links, target });
}

type Run = (who: Who, s: Side) => Promise<{ refused: boolean; text: string }>;
const ENTRIES: [string, Run][] = [
  ["updateCampaign", async (who, s) => { ui(who); return uiRefused(await updateCampaign(C[s], { name: `c-${next()}` })); }],
  ["updateTemplate", async (who, s) => { ui(who); return uiRefused(await updateTemplate(TPL[s], { name: `tpl-${next()}` })); }],
  ["addTargetsToList", async (who, s) => { ui(who); return uiRefused(await addTargetsToList(LIST[s], [T.addUi])); }],
  ["removeTargetFromList", async (who, s) => { ui(who); return uiRefused(await removeTargetFromList(LIST[s], T.rmUi)); }],
  ["MCP campaigns_update", (who, s) => mcp(campaignTools, "campaigns_update", { id: C[s], name: `c-${next()}` }, who)],
  ["MCP campaigns_update_template", (who, s) => mcp(campaignTools, "campaigns_update_template", { id: TPL[s], name: `tpl-${next()}` }, who)],
  ["MCP campaigns_create_step", (who, s) => mcp(campaignTools, "campaigns_create_step", { campaign_id: C[s], order: 2 + n++, template_id: TPL[s], subject: "new", delay_days: 1, send_to: "all" }, who)],
  ["MCP campaigns_update_step", (who, s) => mcp(campaignTools, "campaigns_update_step", { id: STEP[s], subject: `s-${next()}` }, who)],
  ["MCP campaigns_delete_step", (who, s) => mcp(campaignTools, "campaigns_delete_step", { id: STEP_DEL[s] }, who)],
  ["MCP crm_add_to_target_list", (who, s) => mcp(targetListTools, "crm_add_to_target_list", { target_list_id: LIST[s], target_ids: [T.addMcp] }, who)],
  ["MCP crm_remove_from_target_list", (who, s) => mcp(targetListTools, "crm_remove_from_target_list", { target_list_id: LIST[s], target_ids: [T.rmMcp] }, who)],
  ["updateTarget email", async (who, s) => { ui(who); return uiRefused(await updateTarget({ id: TT[s], email: `${next()}@approval-lock.test` })); }],
  ["MCP crm_update_target email", (who, s) => mcp(crmTargetTools, "crm_update_target", { id: TT[s], email: `${next()}@approval-lock.test` }, who)],
  ["PATCH /api/crm/targets/[id] company", async (who, s) => {
    ui(who);
    const res = await patchTarget(
      new NextRequest(`http://localhost/api/crm/targets/${TT[s]}`, { method: "PATCH", body: JSON.stringify({ enrichmentFields: { company: `co-${next()}` } }) }),
      { params: Promise.resolve({ id: TT[s] }) },
    );
    return { refused: res.status !== 200, text: await res.text() };
  }],
  ["MCP campaigns_assign_target_list", (who, s) => mcp(campaignTools, "campaigns_assign_target_list", { campaign_id: C[s], target_list_id: LIST_X }, who)],
  ["MCP campaigns_remove_target_list", (who, s) => mcp(campaignTools, "campaigns_remove_target_list", { campaign_id: C[s], target_list_id: LIST[s] }, who)],
];

describe.each(ENTRIES)("%s", (name, run) => {
  beforeAll(() => prismadb.crm_campaign_steps.create({
    data: { id: FOLLOW_UP, campaign_id: C.lock, order: 99, template_id: TPL.lock, subject: "later", scheduled_at: DUE },
  }));
  afterAll(() => prismadb.crm_campaign_steps.delete({ where: { id: FOLLOW_UP } }));

  it.each(["scheduled", "sent"])("refuses a plain user on a %s campaign and changes nothing", async (status) => {
    await prismadb.crm_campaigns.update({ where: { id: C.lock }, data: { status } });
    const before = await snapshot("lock");
    const r = await run("rep", "lock");
    await prismadb.crm_campaigns.update({ where: { id: C.lock }, data: { status: "scheduled" } });
    expect(r.refused).toBe(true);
    expect(r.text).toContain(CAMPAIGN_LOCKED_MESSAGE);
    expect(await snapshot("lock")).toBe(before.replace(`"status":"${status}"`, '"status":"scheduled"'));
  });

  it("lets a manager change a scheduled campaign", async () => {
    const before = await snapshot("lock");
    const r = await run("boss", "lock");
    expect(r).toMatchObject({ refused: false });
    expect(await snapshot("lock")).not.toBe(before);
  });

  it("lets the owner change a draft campaign", async () => {
    const before = await snapshot("draft");
    const r = await run("rep", "draft");
    expect(r).toMatchObject({ refused: false });
    expect(await snapshot("draft")).not.toBe(before);
  });
});

describe("which statuses lock", () => {
  afterAll(() => prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: "draft" } }));

  it.each([
    ["sending", true],
    ["paused", true],
    ["sent", false],
  ])("%s: locked = %s", async (status, locked) => {
    await prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status } });
    ui("rep");
    const r = uiRefused(await updateCampaign(C.draft, { name: `c-${next()}` }));
    expect(r.refused).toBe(locked);
  });

  // The follow-up that was dispatched with the first email, and the sends it created.
  it.each<[string, string, { scheduled_at?: Date; sent_at?: Date }, string | null, boolean]>([
    ["its follow-up waits for its day", "sent", { scheduled_at: DUE }, null, true],
    ["its follow-up waits again after a resume", "sent", { scheduled_at: DUE }, "sent", true],
    ["its follow-up is going out", "sent", { scheduled_at: DUE, sent_at: DUE }, "queued", true],
    ["a follow-up email is in flight", "sent", { scheduled_at: DUE, sent_at: DUE }, "sending", true],
    ["its follow-up went out", "sent", { scheduled_at: DUE, sent_at: DUE }, "sent", false],
    ["its follow-up had nobody to mail", "sent", { scheduled_at: DUE, sent_at: DUE }, null, false],
    ["its follow-up was added after it was sent", "sent", {}, null, false],
    ["nobody was left to mail", "no_recipients", { scheduled_at: DUE }, null, false],
    ["all emails were withheld, which its user sees as sent", "no_recipients", { scheduled_at: DUE }, "skipped", true],
    ["it was deleted", "deleted", { scheduled_at: DUE }, "queued", false],
  ])("a campaign and its template when %s", async (_name, status, dates, send, locked) => {
    const id = randomUUID(), step_id = randomUUID();
    await prismadb.crm_campaigns.create({
      data: { id, v: 0, name: `c-${tag}`, status: status === "deleted" ? "sent" : status, created_by: U.rep, deletedAt: status === "deleted" ? DUE : null,
        steps: { create: { id: step_id, order: 1, template_id: TPL.draft, subject: "s", ...dates } } },
    });
    if (send) {
      await prismadb.crm_campaign_sends.create({ data: { campaign_id: id, step_id, target_id: TT.draft, email: "a@approval-lock.test", status: send } });
    }
    // The template is also used by C.draft, which is finished.
    await prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: "sent" } });
    ui("rep");
    const template = uiRefused(await updateTemplate(TPL.draft, { name: `tpl-${next()}` }));
    const campaign = status === "deleted" ? template : uiRefused(await updateCampaign(id, { name: `c-${next()}` }));
    await prismadb.crm_campaign_sends.deleteMany({ where: { campaign_id: id } });
    await prismadb.crm_campaigns.delete({ where: { id } });
    expect([campaign.refused, template.refused]).toEqual([locked, locked]);
  });

  it("an email withheld from someone who opted out does not keep a sent campaign locked", async () => {
    await prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: "sent" } });
    await prismadb.crm_Targets.update({ where: { id: TT.draft }, data: { do_not_email: true } });
    const { id } = await prismadb.crm_campaign_sends.create({
      data: { campaign_id: C.draft, step_id: STEP.draft, target_id: TT.draft, email: "a@approval-lock.test", status: "queued" },
    });
    ui("rep");
    const r = uiRefused(await updateCampaign(C.draft, { name: `c-${next()}` }));
    await prismadb.crm_campaign_sends.delete({ where: { id } });
    await prismadb.crm_Targets.update({ where: { id: TT.draft }, data: { do_not_email: false } });
    expect(r.refused).toBe(false);
  });
});

describe("paused campaigns", () => {
  afterAll(() => prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: "draft" } }));

  it("the owner can still pause; then only a manager may edit", async () => {
    await prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: "scheduled" } });
    ui("rep");
    expect(await pauseCampaign(C.draft)).toMatchObject({ status: "paused" });
    expect(uiRefused(await updateCampaign(C.draft, { name: `c-${next()}` })).refused).toBe(true);
    ui("boss");
    const name = `c-${next()}`;
    expect(uiRefused(await updateCampaign(C.draft, { name })).refused).toBe(false);
    expect(await prismadb.crm_campaigns.findUnique({ where: { id: C.draft } })).toMatchObject({ name, status: "paused" });
  });
});

describe("a target that was taken off the list", () => {
  const restoreList = () => prismadb.targetsToTargetLists.create({ data: { target_id: TT.draft, target_list_id: LIST.draft } });

  it.each([
    ["its email is still queued", "sending", "queued", true],
    ["its follow-up still comes", "sent", "sent", true],
    ["it has no email in the campaign", "sending", null, false],
    ["the campaign is finished", "finished", "sent", false],
  ])("a user and the fields an email uses when %s", async (_name, status, send, locked) => {
    const follow = await prismadb.crm_campaign_steps.create({
      data: { campaign_id: C.draft, order: 98, template_id: TPL.draft, subject: "s", scheduled_at: DUE, sent_at: status === "finished" ? DUE : null },
    });
    await prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: status === "finished" ? "sent" : status } });
    await prismadb.targetsToTargetLists.deleteMany({ where: { target_id: TT.draft } });
    if (send) {
      await prismadb.crm_campaign_sends.create({
        data: { campaign_id: C.draft, step_id: STEP.draft, target_id: TT.draft, email: "a@approval-lock.test", status: send },
      });
    }
    ui("rep");
    const r = uiRefused(await updateTarget({ id: TT.draft, company: `co-${next()}` }));
    await prismadb.crm_campaign_sends.deleteMany({ where: { campaign_id: C.draft } });
    await prismadb.crm_campaign_steps.delete({ where: { id: follow.id } });
    await prismadb.crm_campaigns.update({ where: { id: C.draft }, data: { status: "draft" } });
    await restoreList();
    expect(r.refused).toBe(locked);
  });
});

describe("target fields a send does not read", () => {
  it("lets a plain user change them on a target of a scheduled campaign", async () => {
    ui("rep");
    expect(await updateTarget({ id: TT.lock, mobile_phone: "123" })).toMatchObject({ data: { mobile_phone: "123" } });
  });

  it("lets a plain user resend the stored email", async () => {
    const { email } = (await prismadb.crm_Targets.findUnique({ where: { id: TT.lock } }))!;
    ui("rep");
    expect(await updateTarget({ id: TT.lock, email: email!, office_phone: "456" })).toMatchObject({ data: { office_phone: "456" } });
  });
});
