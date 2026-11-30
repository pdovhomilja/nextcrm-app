/**
 * MCP tools apply the same per-object checks as the web UI for the same
 * action (Sentinel F1). DB-backed: CI runs it in the integration job.
 *
 * Fixture: two plain users (`rep`, `other`) and a `boss` (manager). `other`
 * owns one of each record. Each tool is called through its real handler as
 * `rep` on `other`'s record (must be NOT_FOUND and change nothing), as `rep`
 * on his own record, and as `boss` on `other`'s record (both allowed).
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
jest.mock("@/lib/api-keys", () => ({ getApiKey: jest.fn().mockResolvedValue("test-key") }));
jest.mock("@/lib/enrichment/target-enrichment-keys", () => ({
  missingTargetEnrichmentKey: jest.fn().mockResolvedValue(null),
}));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz";
import { inngest } from "@/inngest/client";
import { crmContractTools } from "@/lib/mcp/tools/crm-contracts";
import { crmEnrichmentTools } from "@/lib/mcp/tools/crm-enrichment";
import { crmTargetListTools } from "@/lib/mcp/tools/crm-target-lists";
import { crmTargetTools } from "@/lib/mcp/tools/crm-targets";
import { campaignTools } from "@/lib/mcp/tools/campaigns";
import { crmActivityTools } from "@/lib/mcp/tools/crm-activities";
import { crmOpportunityTools } from "@/lib/mcp/tools/crm-opportunities";

const tag = randomUUID().slice(0, 8);
const U = { rep: randomUUID(), other: randomUUID(), boss: randomUUID() };
// A disabled user: never assignable.
const IDLE = randomUUID();
const rep: AuthzUser = { id: U.rep, role: "user" };
const boss: AuthzUser = { id: U.boss, role: "manager" };
const ACC = { rep: randomUUID(), other: randomUUID() };
const CONTRACT = { rep: randomUUID(), other: randomUUID() };
const CONTACT = { rep: randomUUID(), other: randomUUID() };
const LEAD = { rep: randomUUID(), other: randomUUID() };
const OPP = { rep: randomUUID(), other: randomUUID() };
// `gone`: rep's, soft-deleted in the fixture; `doomed`: other's, deleted by boss in a test.
const TARGET = { rep: randomUUID(), other: randomUUID(), gone: randomUUID(), doomed: randomUUID() };
// LIST.gone: rep's, soft-deleted in the fixture.
const LIST = { rep: randomUUID(), other: randomUUID(), gone: randomUUID() };
const TPL = { rep: randomUUID(), other: randomUUID() };
const CAMP = { rep: randomUUID(), other: randomUUID() };
const STEP = { rep: randomUUID(), other: randomUUID() };

const call = (tools: readonly { name: string; handler: unknown }[], name: string, args: unknown, user: AuthzUser) => {
  const tool = tools.find((t) => t.name === name)!;
  return (tool.handler as any)(args, user.id, user);
};

beforeAll(async () => {
  await prismadb.users.createMany({
    data: (["rep", "other", "boss"] as const).map((k) => ({
      id: U[k], email: `${k}-${tag}@mcp-scope.test`, name: `${k}-${tag}`,
      role: k === "boss" ? "manager" : "user", userStatus: "ACTIVE",
    })),
  });
  await prismadb.users.create({
    data: { id: IDLE, email: `idle-${tag}@mcp-scope.test`, name: `idle-${tag}`, role: "user", userStatus: "INACTIVE" },
  });
  for (const k of ["rep", "other"] as const) {
    await prismadb.crm_Accounts.create({
      data: { id: ACC[k], v: 0, name: `${k}-${tag}`, assigned_to: U[k], createdBy: U[k] },
    });
    await prismadb.crm_Contracts.create({
      data: { id: CONTRACT[k], v: 0, title: `${k}-${tag}`, value: 1, assigned_to: U[k], createdBy: U[k] },
    });
    await prismadb.crm_Contacts.create({
      data: { id: CONTACT[k], last_name: `${k}-${tag}`, email: `c-${k}-${tag}@mcp-scope.test`, assigned_to: U[k], createdBy: U[k] },
    });
    await prismadb.crm_Leads.create({
      data: { id: LEAD[k], lastName: `${k}-${tag}`, assigned_to: U[k], createdBy: U[k] },
    });
    await prismadb.crm_Opportunities.create({
      data: { id: OPP[k], name: `${k}-${tag}`, assigned_to: U[k], createdBy: U[k] },
    });
    await prismadb.crm_Targets.create({
      data: { id: TARGET[k], last_name: `${k}-${tag}`, email: `t-${k}-${tag}@mcp-scope.test`, created_by: U[k] },
    });
    await prismadb.crm_TargetLists.create({ data: { id: LIST[k], name: `${k}-${tag}`, created_by: U[k] } });
    await prismadb.crm_campaign_templates.create({
      data: { id: TPL[k], name: `${k}-${tag}`, content_html: "<p>x</p>", content_json: {}, created_by: U[k] },
    });
    await prismadb.crm_campaigns.create({
      data: { id: CAMP[k], v: 0, name: `${k}-${tag}`, status: "draft", template_id: TPL[k], created_by: U[k] },
    });
    await prismadb.crm_campaign_steps.create({
      data: { id: STEP[k], campaign_id: CAMP[k], order: 1, template_id: TPL[k], subject: "s" },
    });
  }
  await prismadb.crm_Targets.createMany({
    data: [
      { id: TARGET.gone, last_name: `gone-${tag}`, created_by: U.rep, deletedAt: new Date(), deletedBy: U.rep },
      { id: TARGET.doomed, last_name: `doomed-${tag}`, created_by: U.other },
    ],
  });
  await prismadb.crm_TargetLists.create({
    data: { id: LIST.gone, name: `gone-${tag}`, created_by: U.rep, deletedAt: new Date(), deletedBy: U.rep },
  });
});

afterAll(async () => {
  const activities = await prismadb.crm_Activities.findMany({ where: { title: { startsWith: `act-${tag}` } }, select: { id: true } });
  const activityIds = activities.map((a) => a.id);
  await prismadb.crm_ActivityLinks.deleteMany({ where: { activityId: { in: activityIds } } });
  await prismadb.crm_Activities.deleteMany({ where: { id: { in: activityIds } } });
  const campaigns = await prismadb.crm_campaigns.findMany({ where: { name: { contains: tag } }, select: { id: true } });
  const campaignIds = campaigns.map((c) => c.id);
  await prismadb.campaignToTargetLists.deleteMany({ where: { campaign_id: { in: campaignIds } } });
  await prismadb.crm_campaign_steps.deleteMany({ where: { campaign_id: { in: campaignIds } } });
  await prismadb.crm_campaigns.deleteMany({ where: { id: { in: campaignIds } } });
  await prismadb.crm_campaign_templates.deleteMany({ where: { id: { in: Object.values(TPL) } } });
  await prismadb.crm_Contact_Enrichment.deleteMany({ where: { contactId: { in: Object.values(CONTACT) } } });
  await prismadb.crm_Target_Enrichment.deleteMany({ where: { targetId: { in: Object.values(TARGET) } } });
  await prismadb.targetsToTargetLists.deleteMany({ where: { target_list_id: { in: Object.values(LIST) } } });
  const lists = await prismadb.crm_TargetLists.findMany({ where: { name: { contains: tag } }, select: { id: true } });
  const listIds = lists.map((l) => l.id);
  await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: listIds } } });
  await prismadb.crm_TargetLists.deleteMany({ where: { id: { in: listIds } } });
  await prismadb.crm_Leads.deleteMany({ where: { id: { in: Object.values(LEAD) } } });
  await prismadb.crm_Opportunities.deleteMany({ where: { id: { in: Object.values(OPP) } } });
  await prismadb.crm_Contacts.deleteMany({ where: { id: { in: Object.values(CONTACT) } } });
  await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: Object.values(TARGET) } } });
  await prismadb.crm_Targets.deleteMany({ where: { id: { in: Object.values(TARGET) } } });
  const contracts = await prismadb.crm_Contracts.findMany({
    where: { OR: [{ id: { in: Object.values(CONTRACT) } }, { title: { startsWith: `new-${tag}` } }] },
    select: { id: true },
  });
  await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: contracts.map((c) => c.id) } } });
  await prismadb.crm_Contracts.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: Object.values(ACC) } } });
  await prismadb.users.deleteMany({ where: { id: { in: [...Object.values(U), IDLE] } } });
  await prismadb.$disconnect();
});

describe("crm-contracts", () => {
  const titleOf = async (id: string) =>
    (await prismadb.crm_Contracts.findUnique({ where: { id }, select: { title: true } }))!.title;

  it("crm_update_contract: user cannot update another user's contract", async () => {
    await expect(call(crmContractTools, "crm_update_contract", { id: CONTRACT.other, title: "hijack" }, rep)).rejects.toThrow("NOT_FOUND");
    expect(await titleOf(CONTRACT.other)).toBe(`other-${tag}`);
  });

  it("crm_update_contract: own contract as user, any contract as manager", async () => {
    await call(crmContractTools, "crm_update_contract", { id: CONTRACT.rep, title: `rep-${tag}` }, rep);
    await call(crmContractTools, "crm_update_contract", { id: CONTRACT.other, title: `other-${tag}` }, boss);
  });

  const accountOf = async (id: string) =>
    (await prismadb.crm_Contracts.findUnique({ where: { id }, select: { account: true } }))!.account;

  it("crm_update_contract: user cannot move his contract to another user's account", async () => {
    await expect(
      call(crmContractTools, "crm_update_contract", { id: CONTRACT.rep, account: ACC.other }, rep),
    ).rejects.toThrow("NOT_FOUND");
    expect(await accountOf(CONTRACT.rep)).toBeNull();
  });

  it("crm_update_contract: own account as user, any account as manager, unchanged account as user", async () => {
    await call(crmContractTools, "crm_update_contract", { id: CONTRACT.rep, account: ACC.rep }, rep);
    expect(await accountOf(CONTRACT.rep)).toBe(ACC.rep);
    await call(crmContractTools, "crm_update_contract", { id: CONTRACT.rep, account: ACC.other }, boss);
    expect(await accountOf(CONTRACT.rep)).toBe(ACC.other);
    await call(crmContractTools, "crm_update_contract", { id: CONTRACT.rep, account: ACC.other, title: `rep-${tag}` }, rep);
  });

  it("crm_create_contract: user cannot attach a contract to another user's account", async () => {
    await expect(
      call(crmContractTools, "crm_create_contract", { title: `new-${tag}-x`, value: 1, account: ACC.other }, rep),
    ).rejects.toThrow("NOT_FOUND");
    expect(await prismadb.crm_Contracts.count({ where: { title: `new-${tag}-x` } })).toBe(0);
    await call(crmContractTools, "crm_create_contract", { title: `new-${tag}-own`, value: 1, account: ACC.rep }, rep);
    await call(crmContractTools, "crm_create_contract", { title: `new-${tag}-boss`, value: 1, account: ACC.other }, boss);
  });

  it("crm_create_contract / crm_update_contract: a disabled user cannot be the assignee", async () => {
    await expect(
      call(crmContractTools, "crm_create_contract", { title: `new-${tag}-idle`, value: 1, assigned_to: IDLE }, boss),
    ).rejects.toThrow("NOT_FOUND");
    expect(await prismadb.crm_Contracts.count({ where: { title: `new-${tag}-idle` } })).toBe(0);
    await expect(
      call(crmContractTools, "crm_update_contract", { id: CONTRACT.other, assigned_to: IDLE }, boss),
    ).rejects.toThrow("NOT_FOUND");
    expect((await prismadb.crm_Contracts.findUnique({ where: { id: CONTRACT.other } }))!.assigned_to).toBe(U.other);
    await call(crmContractTools, "crm_create_contract", { title: `new-${tag}-assigned`, value: 1, assigned_to: U.other }, rep);
  });

  it("crm_delete_contract: user cannot delete another user's contract", async () => {
    await expect(call(crmContractTools, "crm_delete_contract", { id: CONTRACT.other }, rep)).rejects.toThrow("NOT_FOUND");
    expect((await prismadb.crm_Contracts.findUnique({ where: { id: CONTRACT.other } }))!.deletedAt).toBeNull();
  });

  it("crm_delete_contract: own contract as user, any contract as manager", async () => {
    await call(crmContractTools, "crm_delete_contract", { id: CONTRACT.rep }, rep);
    await call(crmContractTools, "crm_delete_contract", { id: CONTRACT.other }, boss);
  });
});

describe("crm-enrichment", () => {
  const fields = [{ name: "industry" }];
  const enrich = (name: string, args: object, user: AuthzUser) =>
    call(crmEnrichmentTools, name, { ...args, fields }, user);

  beforeEach(() => (inngest.send as jest.Mock).mockClear());

  it.each([
    ["crm_enrich_contact", { contactId: CONTACT.other }],
    ["crm_enrich_contact_bulk", { contactIds: [CONTACT.rep, CONTACT.other] }],
    ["crm_enrich_target", { targetId: TARGET.other }],
    ["crm_enrich_target_bulk", { targetIds: [TARGET.rep, TARGET.other] }],
  ])("%s: user cannot enrich another user's record", async (name, args) => {
    await expect(enrich(name, args, rep)).rejects.toThrow("NOT_FOUND");
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it.each([
    ["crm_enrich_contact", { contactId: CONTACT.rep }, { contactId: CONTACT.other }],
    ["crm_enrich_contact_bulk", { contactIds: [CONTACT.rep] }, { contactIds: [CONTACT.other] }],
    ["crm_enrich_target", { targetId: TARGET.rep }, { targetId: TARGET.other }],
    ["crm_enrich_target_bulk", { targetIds: [TARGET.rep] }, { targetIds: [TARGET.other] }],
  ])("%s: own record as user, any record as manager", async (name, own, foreign) => {
    await enrich(name, own, rep);
    await enrich(name, foreign, boss);
    expect(inngest.send).toHaveBeenCalledTimes(2);
  });
});

describe("crm-target-lists", () => {
  const members = async (listId: string) =>
    (await prismadb.targetsToTargetLists.findMany({ where: { target_list_id: listId }, select: { target_id: true } }))
      .map((r) => r.target_id);

  it("crm_add_to_target_list: user cannot add another user's target to his list", async () => {
    // Same as the addTargetsToList action: targets the caller cannot access are dropped.
    await call(crmTargetListTools, "crm_add_to_target_list", { target_list_id: LIST.rep, target_ids: [TARGET.rep, TARGET.other] }, rep);
    expect(await members(LIST.rep)).toEqual([TARGET.rep]);
    const list = await call(crmTargetListTools, "crm_get_target_list", { id: LIST.rep, limit: 50, offset: 0 }, rep);
    expect(JSON.stringify(list)).not.toContain(TARGET.other);
  });

  it("crm_add_to_target_list: user can add his own target to his own list", async () => {
    await prismadb.targetsToTargetLists.deleteMany({ where: { target_list_id: LIST.rep } });
    const res = await call(crmTargetListTools, "crm_add_to_target_list", { target_list_id: LIST.rep, target_ids: [TARGET.rep] }, rep);
    expect(res.data.added).toBe(1);
    expect(await members(LIST.rep)).toContain(TARGET.rep);
  });

  it("crm_add_to_target_list: a soft-deleted target is not attached, even the caller's own", async () => {
    const res = await call(crmTargetListTools, "crm_add_to_target_list", { target_list_id: LIST.rep, target_ids: [TARGET.gone] }, rep);
    expect(res.data.added).toBe(0);
    expect(await members(LIST.rep)).not.toContain(TARGET.gone);
  });

  it("crm_add_to_target_list: manager can add any target", async () => {
    await call(crmTargetListTools, "crm_add_to_target_list", { target_list_id: LIST.other, target_ids: [TARGET.other] }, boss);
    expect(await members(LIST.other)).toEqual([TARGET.other]);
  });

  const L = crmTargetListTools;
  // Sorted by action: two writes can land in the same millisecond.
  const audit = async (id: string) =>
    (await prismadb.crm_AuditLog.findMany({ where: { entityId: id }, select: { action: true, userId: true } }))
      .sort((x, y) => x.action.localeCompare(y.action));

  it("a user cannot update, delete or remove from another user's list", async () => {
    const members = { target_list_id: LIST.other, target_ids: [TARGET.other] };
    await expect(call(L, "crm_update_target_list", { id: LIST.other, name: `x-${tag}` }, rep)).rejects.toThrow("NOT_FOUND");
    await expect(call(L, "crm_delete_target_list", { id: LIST.other }, rep)).rejects.toThrow("NOT_FOUND");
    await expect(call(L, "crm_remove_from_target_list", members, rep)).rejects.toThrow("NOT_FOUND");
    const row = await prismadb.crm_TargetLists.findUnique({ where: { id: LIST.other } });
    expect(row).toMatchObject({ name: `other-${tag}`, deletedAt: null });
    expect(await prismadb.targetsToTargetLists.count({ where: { target_list_id: LIST.other } })).toBe(1);
  });

  it("a manager updates another user's list, with an audit row; a soft-deleted list is NOT_FOUND", async () => {
    await call(L, "crm_update_target_list", { id: LIST.other, name: `boss-${tag}` }, boss);
    expect((await prismadb.crm_TargetLists.findUnique({ where: { id: LIST.other } }))?.name).toBe(`boss-${tag}`);
    expect(await audit(LIST.other)).toEqual([
      { action: "relation_added", userId: U.boss },
      { action: "updated", userId: U.boss },
    ]);
    await expect(call(L, "crm_update_target_list", { id: LIST.gone, name: `x-${tag}` }, boss)).rejects.toThrow("NOT_FOUND");
    expect((await prismadb.crm_TargetLists.findUnique({ where: { id: LIST.gone } }))?.name).toBe(`gone-${tag}`);
  });

  it("crm_create_target_list: the caller is the creator, with an audit row", async () => {
    const res = await call(L, "crm_create_target_list", { name: `new-${tag}` }, rep);
    expect(res.data).toMatchObject({ name: `new-${tag}`, created_by: U.rep });
    expect(await audit(res.data.id)).toEqual([{ action: "created", userId: U.rep }]);
  });
});

describe("campaigns", () => {
  const camp = (name: string, args: object, user: AuthzUser) => call(campaignTools, name, args, user);
  // Each tool that takes a template_id: [tool, args using template t, campaign/step owned by "who"]
  const templateCases = [
    ["campaigns_create", (t: string, who: "rep" | "other") => ({ name: `new-${tag}-${who}`, template_id: t })],
    ["campaigns_update", (t: string, who: "rep" | "other") => ({ id: CAMP[who], template_id: t })],
    ["campaigns_create_step", (t: string, who: "rep" | "other") => ({ campaign_id: CAMP[who], order: 2, template_id: t, subject: "s", delay_days: 0, send_to: "all" })],
    ["campaigns_update_step", (t: string, who: "rep" | "other") => ({ id: STEP[who], template_id: t })],
  ] as const;

  it.each(templateCases)("%s: user cannot use another user's template", async (name, args) => {
    await expect(camp(name, args(TPL.other, "rep"), rep)).rejects.toThrow("NOT_FOUND");
    expect(await prismadb.crm_campaigns.count({ where: { name: `new-${tag}-rep` } })).toBe(0);
    expect((await prismadb.crm_campaigns.findUnique({ where: { id: CAMP.rep } }))!.template_id).toBe(TPL.rep);
    expect(await prismadb.crm_campaign_steps.count({ where: { campaign_id: CAMP.rep } })).toBe(1);
    expect((await prismadb.crm_campaign_steps.findUnique({ where: { id: STEP.rep } }))!.template_id).toBe(TPL.rep);
  });

  it.each(templateCases)("%s: own template as user, any template as manager", async (name, args) => {
    await camp(name, args(TPL.rep, "rep"), rep);
    await camp(name, args(TPL.other, "other"), boss);
  });

  it("campaigns_assign_target_list: user cannot attach another user's target list", async () => {
    await expect(
      camp("campaigns_assign_target_list", { campaign_id: CAMP.rep, target_list_id: LIST.other }, rep),
    ).rejects.toThrow("NOT_FOUND");
    expect(await prismadb.campaignToTargetLists.count({ where: { campaign_id: CAMP.rep } })).toBe(0);
  });

  it("campaigns_assign_target_list: own list as user, any list as manager", async () => {
    await camp("campaigns_assign_target_list", { campaign_id: CAMP.rep, target_list_id: LIST.rep }, rep);
    await camp("campaigns_assign_target_list", { campaign_id: CAMP.other, target_list_id: LIST.other }, boss);
  });
});

describe("crm-activities", () => {
  const note = (title: string, entityType: string, entityId: string, user: AuthzUser) =>
    call(crmActivityTools, "crm_create_activity", {
      type: "note", title, date: new Date().toISOString(), status: "completed", links: [{ entityType, entityId }],
    }, user);

  it.each([
    ["account", ACC],
    ["contact", CONTACT],
    ["contract", CONTRACT],
    ["lead", LEAD],
    ["opportunity", OPP],
  ] as const)("crm_create_activity: user cannot link to another user's %s", async (entityType, ids) => {
    await expect(note(`act-${tag}-x`, entityType, ids.other, rep)).rejects.toThrow("NOT_FOUND");
    expect(await prismadb.crm_Activities.count({ where: { title: `act-${tag}-x` } })).toBe(0);
  });

  it.each([
    ["account", ACC],
    ["lead", LEAD],
    ["opportunity", OPP],
  ] as const)("crm_create_activity: own %s as user, any as manager", async (entityType, ids) => {
    await note(`act-${tag}-own`, entityType, ids.rep, rep);
    await note(`act-${tag}-boss`, entityType, ids.other, boss);
  });
});

describe("crm_update_opportunity: sales stage", () => {
  const STAGE = { plain: randomUUID(), qualified: randomUUID() };
  const move = (id: string, sales_stage_id: string, user: AuthzUser) =>
    call(crmOpportunityTools, "crm_update_opportunity", { id, sales_stage_id }, user);
  const stageChanged = () =>
    (inngest.send as jest.Mock).mock.calls.filter(([e]) => e.name === "crm/opportunity.stage-changed").map(([e]) => e.data);

  beforeAll(async () => {
    await prismadb.crm_Opportunities_Sales_Stages.createMany({
      data: [
        { id: STAGE.plain, name: `plain-${tag}`, order: 9001 },
        { id: STAGE.qualified, name: `qualified-${tag}`, order: 9002, stage_kind: "qualified" },
      ],
    });
  });
  beforeEach(() => (inngest.send as jest.Mock).mockClear());
  afterAll(async () => {
    await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: Object.values(OPP) } } });
    await prismadb.crm_Opportunities.updateMany({ where: { id: { in: Object.values(OPP) } }, data: { sales_stage: null } });
    await prismadb.crm_Opportunities_Sales_Stages.deleteMany({ where: { id: { in: Object.values(STAGE) } } });
  });

  it("a user cannot move another user's opportunity: NOT_FOUND, nothing changes, no reaction", async () => {
    await expect(move(OPP.other, STAGE.plain, rep)).rejects.toThrow("NOT_FOUND");
    const row = await prismadb.crm_Opportunities.findUnique({ where: { id: OPP.other } });
    expect(row?.sales_stage).toBeNull();
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("moving an own deal saves the stage, stamps stage_entered_at, fires stage-changed and is audited", async () => {
    const res = await move(OPP.rep, STAGE.plain, rep);
    expect(res.data.sales_stage).toBe(STAGE.plain);
    const row = await prismadb.crm_Opportunities.findUnique({ where: { id: OPP.rep } });
    expect(row?.sales_stage).toBe(STAGE.plain);
    expect(row?.stage_entered_at).toBeInstanceOf(Date);
    expect(stageChanged()).toEqual([{ record_id: OPP.rep, to_stage: STAGE.plain }]);
    const audit = await prismadb.crm_AuditLog.findFirst({ where: { entityId: OPP.rep, action: "updated", userId: U.rep } });
    expect(audit?.changes).toEqual(expect.arrayContaining([{ field: "sales_stage", old: null, new: STAGE.plain }]));
  });

  it("a manager can move another user's deal", async () => {
    await move(OPP.other, STAGE.plain, boss);
    expect(stageChanged()).toEqual([{ record_id: OPP.other, to_stage: STAGE.plain }]);
  });

  it("the quote approval gate holds a deal out of a qualified stage until it is approved", async () => {
    await expect(move(OPP.rep, STAGE.qualified, rep)).rejects.toThrow(/quote approval is required/i);
    expect((await prismadb.crm_Opportunities.findUnique({ where: { id: OPP.rep } }))?.sales_stage).toBe(STAGE.plain);
    expect(stageChanged()).toEqual([]);

    await prismadb.crm_Opportunities.update({ where: { id: OPP.rep }, data: { approval_status: "APPROVED" } });
    await move(OPP.rep, STAGE.qualified, rep);
    expect(stageChanged()).toEqual([{ record_id: OPP.rep, to_stage: STAGE.qualified }]);
  });

  it("null clears the stage; a random id is NOT_FOUND, not an FK error", async () => {
    await expect(move(OPP.rep, randomUUID(), rep)).rejects.toThrow("NOT_FOUND");
    await call(crmOpportunityTools, "crm_update_opportunity", { id: OPP.rep, sales_stage_id: null }, rep);
    expect((await prismadb.crm_Opportunities.findUnique({ where: { id: OPP.rep } }))?.sales_stage).toBeNull();
  });

  it("crm_list_opportunity_options lists the stages by order", async () => {
    const { data } = await call(crmOpportunityTools, "crm_list_opportunity_options", {}, rep);
    const orders = data.stages.map((s: { order: number | null }) => s.order).filter((o: number | null) => o !== null);
    expect(orders).toEqual([...orders].sort((a: number, b: number) => a - b));
    expect(data.stages).toEqual(
      expect.arrayContaining([
        { id: STAGE.plain, name: `plain-${tag}`, order: 9001, probability: null, stage_kind: null },
        { id: STAGE.qualified, name: `qualified-${tag}`, order: 9002, probability: null, stage_kind: "qualified" },
      ]),
    );
  });
});

describe("crm-targets", () => {
  const T = crmTargetTools;
  const ids = (r: { data: { id: string }[] }) => r.data.map((t) => t.id).sort();
  const emailOf = async (id: string) =>
    (await prismadb.crm_Targets.findUnique({ where: { id }, select: { email: true } }))!.email;
  const search = (user: AuthzUser) => call(T, "crm_search_targets", { query: tag, limit: 50, offset: 0 }, user);

  it("list, search and get: a user sees only the targets he created", async () => {
    expect(ids(await call(T, "crm_list_targets", { limit: 50, offset: 0 }, rep))).toEqual([TARGET.rep]);
    expect(ids(await search(rep))).toEqual([TARGET.rep]);
    await expect(call(T, "crm_get_target", { id: TARGET.rep }, rep)).resolves.toMatchObject({ data: { id: TARGET.rep } });
    await expect(call(T, "crm_get_target", { id: TARGET.other }, rep)).rejects.toThrow("NOT_FOUND");
  });

  it("update and delete: a user cannot touch another user's target", async () => {
    await expect(call(T, "crm_update_target", { id: TARGET.other, email: "hijack@mcp-scope.test" }, rep)).rejects.toThrow("NOT_FOUND");
    await expect(call(T, "crm_delete_target", { id: TARGET.other }, rep)).rejects.toThrow("NOT_FOUND");
    expect(await emailOf(TARGET.other)).toBe(`t-other-${tag}@mcp-scope.test`);
    expect((await prismadb.crm_Targets.findUnique({ where: { id: TARGET.other } }))!.deletedAt).toBeNull();
    await call(T, "crm_update_target", { id: TARGET.rep, email: `t2-rep-${tag}@mcp-scope.test` }, rep);
    expect(await emailOf(TARGET.rep)).toBe(`t2-rep-${tag}@mcp-scope.test`);
  });

  it("a manager reads, updates and deletes any user's target", async () => {
    expect(ids(await search(boss))).toEqual([TARGET.rep, TARGET.other, TARGET.doomed].sort());
    await expect(call(T, "crm_get_target", { id: TARGET.other }, boss)).resolves.toMatchObject({ data: { id: TARGET.other } });
    await call(T, "crm_update_target", { id: TARGET.other, email: `t2-other-${tag}@mcp-scope.test` }, boss);
    expect(await emailOf(TARGET.other)).toBe(`t2-other-${tag}@mcp-scope.test`);
    await call(T, "crm_delete_target", { id: TARGET.doomed }, boss);
    expect((await prismadb.crm_Targets.findUnique({ where: { id: TARGET.doomed } }))!.deletedAt).not.toBeNull();
  });

  it("a soft-deleted target is NOT_FOUND for its creator and for a manager, and is not listed", async () => {
    for (const id of [TARGET.gone, TARGET.doomed]) {
      for (const user of [rep, boss]) {
        await expect(call(T, "crm_get_target", { id }, user)).rejects.toThrow("NOT_FOUND");
        await expect(call(T, "crm_update_target", { id, email: "x@mcp-scope.test" }, user)).rejects.toThrow("NOT_FOUND");
        await expect(call(T, "crm_delete_target", { id }, user)).rejects.toThrow("NOT_FOUND");
      }
    }
    expect(await emailOf(TARGET.gone)).toBeNull();
    expect(ids(await search(boss))).toEqual([TARGET.rep, TARGET.other].sort());
  });
});
