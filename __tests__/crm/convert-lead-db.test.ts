/**
 * "Convert to deal" on a lead, and the conversion rate that counts it, against a real Postgres: one deal per lead, all
 * or nothing, the permissions of editing the lead and creating the deal, and the same rate on both report screens.
 * DB-backed: CI runs it in the integration job.
 *
 * Fixture: owner (role user) creates the leads; rep (role user) owns nothing; partner has one account. Each report
 * test has a month of 2005 of its own. Expected figures are worked out by hand.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/sendmail", () => ({ __esModule: true, default: jest.fn(async () => undefined) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/crm/opportunities/service", () => {
  const actual = jest.requireActual("@/lib/crm/opportunities/service");
  return { ...actual, createOpportunity: jest.fn(actual.createOpportunity) };
});

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { inngest } from "@/inngest/client";
import sendEmail from "@/lib/sendmail";
import { invalidatePluginCache } from "@/lib/plugins/state";
import { getReportScope } from "@/lib/authz/scopes/report-scope";
import { createOpportunity } from "@/lib/crm/opportunities/service";
import { getLead } from "@/actions/crm/get-lead";
import { convertLeadToDeal } from "@/actions/crm/leads/convert-lead-to-deal";
import { deleteLead } from "@/actions/crm/leads/delete-lead";
import { restoreLead } from "@/actions/crm/leads/restore-lead";
import { deleteOpportunity } from "@/actions/crm/opportunities/delete-opportunity";
import { restoreOpportunity } from "@/actions/crm/opportunities/restore-opportunity";
import { getConversionRate } from "@/actions/reports/leads";
import { getDashboardKPIs } from "@/actions/reports/dashboard";

const tag = randomUUID().slice(0, 8);
const U = { owner: randomUUID(), rep: randomUUID(), manager: randomUUID(), partner: randomUUID() };
const STAGE = { entry: randomUUID(), later: randomUUID() };
const mine = { createdBy: { in: Object.values(U) } };
const as = (who: keyof typeof U | null) => (getSession as jest.Mock).mockResolvedValue(who && { user: { id: U[who] } });

type LeadData = Partial<Parameters<typeof prismadb.crm_Leads.create>[0]["data"]>;
const addLead = async (data: LeadData = {}) =>
  (await prismadb.crm_Leads.create({ data: { lastName: `Novak-${tag}`, createdBy: U.owner, ...data } as never })).id;
const addAccount = async (data: object = {}) =>
  (await prismadb.crm_Accounts.create({ data: { v: 0, name: `Acc-${tag}`, createdBy: U.owner, ...data } })).id;
const convert = async (id: string) => {
  const res = await convertLeadToDeal(id);
  if (res.error !== undefined) throw new Error(res.error);
  return res.opportunityId;
};
const lead = (id: string) => prismadb.crm_Leads.findUniqueOrThrow({ where: { id } });
const deal = (id: string) => prismadb.crm_Opportunities.findUniqueOrThrow({ where: { id } });
const rowCounts = () =>
  Promise.all([prismadb.crm_Accounts.count({ where: mine }), prismadb.crm_Contacts.count({ where: mine }), prismadb.crm_Opportunities.count({ where: mine })]);

beforeAll(async () => {
  await prismadb.users.createMany({
    data: Object.entries(U).map(([k, id]) => ({
      id, email: `${k}-${tag}@convert.test`, name: k, role: k === "owner" || k === "rep" ? "user" : (k as "manager" | "partner"), userStatus: "ACTIVE" as const,
    })),
  });
  await prismadb.crm_Opportunities_Sales_Stages.createMany({
    data: [{ id: STAGE.later, v: 0, name: `later-${tag}`, order: -999 }, { id: STAGE.entry, v: 0, name: `entry-${tag}`, order: -1000 }],
  });
});

beforeEach(() => {
  as("owner");
  (inngest.send as jest.Mock).mockClear();
  (sendEmail as jest.Mock).mockClear();
});

afterAll(async () => {
  await prismadb.crm_AuditLog.deleteMany({ where: { userId: { in: Object.values(U) } } });
  await prismadb.crm_Leads.deleteMany({ where: mine });
  await prismadb.crm_Opportunities.deleteMany({ where: mine });
  await prismadb.crm_Contacts.deleteMany({ where: mine });
  await prismadb.crm_Accounts.deleteMany({ where: mine });
  await prismadb.crm_Opportunities_Sales_Stages.deleteMany({ where: { id: { in: Object.values(STAGE) } } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(U) } } });
  await prismadb.$disconnect();
});

describe("convertLeadToDeal", () => {
  it("creates the account, the contact and the deal, links the lead and logs each of them", async () => {
    const id = await addLead({ firstName: "Jana", company: `Co-${tag}`, email: `jana-${tag}@co.test`, phone: "123", jobTitle: "CTO", description: "Wants a demo" });
    const opportunityId = await convert(id);

    const d = await deal(opportunityId);
    expect(d).toMatchObject({
      name: `Co-${tag}`, description: "Wants a demo", sales_stage: STAGE.entry, status: "ACTIVE", close_date: null, assigned_to: U.owner, createdBy: U.owner,
    });
    expect(Number(d.budget)).toBe(0);
    expect(await prismadb.crm_Accounts.findUniqueOrThrow({ where: { id: d.account! } })).toMatchObject({ name: `Co-${tag}`, assigned_to: U.owner });
    expect(await prismadb.crm_Contacts.findUniqueOrThrow({ where: { id: d.contact! } })).toMatchObject({
      first_name: "Jana", last_name: `Novak-${tag}`, email: `jana-${tag}@co.test`, office_phone: "123", position: "CTO", accountsIDs: d.account,
    });
    const after = await lead(id);
    expect(after).toMatchObject({ converted_opportunity_id: opportunityId, accountsIDs: d.account, updatedBy: U.owner });
    expect(Math.abs(Date.now() - after.converted_at!.getTime())).toBeLessThan(60_000);

    const audits = await prismadb.crm_AuditLog.findMany({ where: { entityId: { in: [id, opportunityId, d.account!, d.contact!] } } });
    expect(audits.map((a) => `${a.entityType} ${a.action} ${a.userId === U.owner}`).sort()).toEqual([
      "account created true", "contact created true", "lead updated true", "opportunity created true",
    ]);
    expect(audits.find((a) => a.entityType === "lead")!.changes).toEqual(expect.arrayContaining([
      { field: "converted_opportunity_id", old: null, new: opportunityId },
      { field: "converted_at", old: null, new: after.converted_at!.toISOString() },
    ]));
    expect((inngest.send as jest.Mock).mock.calls.map(([e]) => e.name).sort()).toEqual([
      "crm/account.saved", "crm/contact.saved", "crm/lead.saved", "crm/opportunity.saved", "crm/opportunity.stage-changed",
    ]);
  });

  it("uses the lead's account and the contact with the same email on it, and no similar one", async () => {
    const account = await addAccount();
    const contact = (last_name: string, email: string) =>
      prismadb.crm_Contacts.create({ data: { last_name, email, accountsIDs: account, createdBy: U.owner } });
    await contact("Similar", `jaXn-${tag}@co.test`);
    const known = await contact("Known", `JA_N-${tag}@co.test`);
    const before = await rowCounts();
    const opportunityId = await convert(await addLead({ accountsIDs: account, email: `ja_n-${tag}@co.test` }));
    expect(await deal(opportunityId)).toMatchObject({ name: `Novak-${tag}`, account, contact: known.id });
    expect(await rowCounts()).toEqual([before[0], before[1], before[2] + 1]);
  });

  it("adds the person as a contact when the one with that email belongs to a colleague", async () => {
    const account = await addAccount({ assigned_to: U.rep });
    const email = `shared-${tag}@co.test`;
    const theirs = await prismadb.crm_Contacts.create({ data: { last_name: "Theirs", email, accountsIDs: account, createdBy: U.owner } });
    const id = await addLead({ accountsIDs: account, assigned_to: U.rep, email });
    as("rep");
    const d = await deal(await convert(id));
    expect(d).toMatchObject({ account, assigned_to: U.rep });
    expect(d.contact).not.toBe(theirs.id);
  });

  it("keeps the deal, its audit row and the later events when the stage event cannot be sent", async () => {
    const id = await addLead();
    (inngest.send as jest.Mock).mockImplementation(async ({ name }) => {
      if (name === "crm/opportunity.stage-changed") throw new Error("event bus down");
    });
    const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const opportunityId = await convert(id);
    expect((await lead(id)).converted_opportunity_id).toBe(opportunityId);
    expect(await prismadb.crm_AuditLog.count({ where: { entityId: { in: [id, opportunityId] } } })).toBe(2);
    expect((inngest.send as jest.Mock).mock.calls.map(([e]) => e.name)).toContain("crm/opportunity.saved");
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
    (inngest.send as jest.Mock).mockImplementation(async () => undefined);
  });

  it("gives two people who convert at the same moment one and the same deal", async () => {
    const id = await addLead({ company: `Race-${tag}` });
    const before = await rowCounts();
    (getSession as jest.Mock).mockResolvedValueOnce({ user: { id: U.owner } }).mockResolvedValueOnce({ user: { id: U.manager } });
    // Hold each permission check until both have passed it, so that both see a lead that is not converted.
    const realFind = prismadb.crm_Leads.findFirst.bind(prismadb.crm_Leads) as (...args: unknown[]) => Promise<unknown>;
    let arrived = 0;
    let release!: () => void;
    const bothChecked = new Promise<void>((r) => (release = r));
    const spy = jest.spyOn(prismadb.crm_Leads, "findFirst").mockImplementation((async (...args: unknown[]) => {
      const row = await realFind(...args);
      if (++arrived === 2) release();
      await bothChecked;
      return row;
    }) as never);
    const [a, b] = await Promise.all([convert(id), convert(id)]);
    spy.mockRestore();

    expect(arrived).toBe(2);
    expect(a).toBe(b);
    expect(await rowCounts()).toEqual(before.map((n) => n + 1));
    expect(await prismadb.crm_AuditLog.count({ where: { entityId: id } })).toBe(1);
  });

  it("returns the same deal on a second click, and a new one on the same contact after the deal was deleted", async () => {
    const id = await addLead({ company: `Again-${tag}` });
    const first = await convert(id);
    const before = await rowCounts();
    expect(await convert(id)).toBe(first);
    expect(await rowCounts()).toEqual(before);

    expect(await deleteOpportunity(first)).toEqual({ success: true });
    const second = await convert(id);
    expect(second).not.toBe(first);
    expect(await rowCounts()).toEqual([before[0], before[1], before[2] + 1]);
    expect((await deal(second)).contact).toBe((await deal(first)).contact);
    expect((await lead(id)).converted_opportunity_id).toBe(second);
  });

  it("writes nothing when the deal fails after the account and the contact were written", async () => {
    const id = await addLead({ company: `Fail-${tag}` });
    const before = await rowCounts();
    (createOpportunity as jest.Mock).mockRejectedValueOnce(new Error("deal write failed"));
    jest.spyOn(console, "log").mockImplementationOnce(() => undefined);
    expect(await convertLeadToDeal(id)).toEqual({ error: "Failed to convert lead" });
    expect(await rowCounts()).toEqual(before);
    expect(await lead(id)).toMatchObject({ converted_at: null, converted_opportunity_id: null, accountsIDs: null });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it.each<[string, keyof typeof U | null, () => Promise<LeadData>, string]>([
    ["nobody signed in", null, async () => ({}), "Unauthorized"],
    ["a user who may not edit the lead", "rep", async () => ({}), "Forbidden"],
    ["a user who may edit the lead but not its account", "rep", async () => ({ assigned_to: U.rep, accountsIDs: await addAccount() }), "Forbidden"],
    ["a deleted account", "owner", async () => ({ accountsIDs: await addAccount({ deletedAt: new Date() }) }), "Forbidden"],
    ["a deleted lead", "owner", async () => ({ deletedAt: new Date() }), "Forbidden"],
    ["a partner on an account that is not theirs", "partner", async () => ({ accountsIDs: await addAccount() }), "Forbidden"],
  ])("refuses %s and writes nothing", async (_name, who, data, error) => {
    const id = await addLead(await data());
    const before = await rowCounts();
    as(who);
    expect(await convertLeadToDeal(id)).toEqual({ error });
    expect(await rowCounts()).toEqual(before);
    expect((await lead(id)).converted_opportunity_id).toBeNull();
  });

  it("lets a partner convert a lead of their account, as they may edit it and add deals there", async () => {
    const account = await addAccount({ partnerUserId: U.partner });
    const id = await addLead({ accountsIDs: account });
    as("partner");
    expect(await deal(await convert(id))).toMatchObject({ account, assigned_to: U.partner, createdBy: U.partner });
  });

  it("gives the deal to the lead's assignee, and to the caller if the assignee is not active", async () => {
    as("manager");
    const forRep = await deal(await convert(await addLead({ assigned_to: U.rep })));
    expect(forRep).toMatchObject({ assigned_to: U.rep, createdBy: U.manager });
    expect((sendEmail as jest.Mock).mock.calls.map(([m]) => m.to)).toEqual([`rep-${tag}@convert.test`]);
    await prismadb.users.update({ where: { id: U.rep }, data: { userStatus: "INACTIVE" } });
    try {
      expect(await deal(await convert(await addLead({ assigned_to: U.rep })))).toMatchObject({ assigned_to: U.manager });
    } finally {
      await prismadb.users.update({ where: { id: U.rep }, data: { userStatus: "ACTIVE" } });
    }
  });

  it("gives a deal to a partner only on their own account", async () => {
    as("manager");
    const theirs = await addAccount({ partnerUserId: U.partner });
    expect(await deal(await convert(await addLead({ assigned_to: U.partner, accountsIDs: theirs })))).toMatchObject({ assigned_to: U.partner });
    (sendEmail as jest.Mock).mockClear();
    expect(await deal(await convert(await addLead({ assigned_to: U.partner, accountsIDs: await addAccount() })))).toMatchObject({ assigned_to: U.manager });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each<[string, "rep" | "partner", () => Promise<LeadData>, LeadData]>([
    ["reassigned to a colleague", "rep", async () => ({ assigned_to: U.rep }), { assigned_to: U.owner }],
    ["unlinked from the partner's account", "partner", async () => ({ accountsIDs: await addAccount({ partnerUserId: U.partner }) }), { accountsIDs: null }],
  ])("refuses a lead that is %s while the conversion waits for the lock", async (_name, who, data, change) => {
    const id = await addLead(await data());
    const before = await rowCounts();
    as(who);
    let pending!: Promise<unknown>;
    await prismadb.$transaction(async (db) => {
      await db.crm_Leads.update({ where: { id }, data: change as never });
      pending = convertLeadToDeal(id);
      for (let i = 0; ; i++) {
        const [{ n }] = await prismadb.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%crm_Leads%FOR UPDATE%'`;
        if (n === 1) break;
        if (i === 100) throw new Error("the conversion never waited for the lock");
        await new Promise((r) => setTimeout(r, 20));
      }
    });
    expect(await pending).toEqual({ error: "Forbidden" });
    expect(await rowCounts()).toEqual(before);
  });

  it("offers the deal on the lead page only to those who may open it", async () => {
    const id = await addLead({ assigned_to: U.rep });
    expect((await getLead(id))?.canOpenDeal).toBeUndefined();
    as("manager");
    await convert(id);
    expect((await getLead(id))?.canOpenDeal).toBe(true);
    as("rep");
    expect((await getLead(id))?.canOpenDeal).toBe(true);
    // The owner created the lead and still sees it, but the deal is the rep's.
    as("owner");
    expect((await getLead(id))?.canOpenDeal).toBe(false);
  });

  it("converts more leads at once than the pool has connections", async () => {
    const ids = await Promise.all(Array.from({ length: 25 }, () => addLead({ assigned_to: U.rep })));
    invalidatePluginCache();
    expect(new Set(await Promise.all(ids.map(convert))).size).toBe(25);
  });
});

describe("the conversion rate", () => {
  const created = (month: string) => new Date(`2005-${month}-15T12:00:00.000Z`);
  const addLeads = (month: string, n: number, data: LeadData = {}) => Promise.all(Array.from({ length: n }, () => addLead({ createdAt: created(month), ...data })));
  // What the leads report shows; the card on the overview must show the same.
  const rate = async (month: string, who: "owner" | "rep" = "owner") => {
    const filters = { dateFrom: new Date(`2005-${month}-01T00:00:00.000Z`), dateTo: new Date(`2005-${month}-28T00:00:00.000Z`) };
    const scope = getReportScope({ id: U[who], role: "user" });
    const report = await getConversionRate(filters, scope);
    const card = (await getDashboardKPIs(filters, "EUR", scope)).find((k) => k.label === "conversionRate");
    expect(card).toMatchObject({ value: report.rate, href: "/reports/leads" });
    return report;
  };

  it("3 leads and 6 unrelated deals: 0%; one lead converted: 33%; all three: 100%", async () => {
    const leads = await addLeads("03", 3);
    await prismadb.crm_Opportunities.createMany({
      data: Array.from({ length: 6 }, (_, i) => ({ name: `d${i}-${tag}`, createdBy: U.owner, created_on: created("03"), status: i < 2 ? ("CLOSED" as const) : ("ACTIVE" as const) })),
    });
    expect(await rate("03")).toEqual({ leads: 3, converted: 0, rate: 0 });
    await convert(leads[0]);
    expect(await rate("03")).toEqual({ leads: 3, converted: 1, rate: 33 });
    await convert(leads[1]);
    await convert(leads[2]);
    expect(await rate("03")).toEqual({ leads: 3, converted: 3, rate: 100 });
  });

  it("has no rate without leads", async () => {
    expect(await rate("04")).toEqual({ leads: 0, converted: 0, rate: null });
  });

  it("follows a deleted and restored deal, and a deleted and restored lead", async () => {
    const [a] = await addLeads("05", 2);
    const opportunityId = await convert(a);
    expect((await rate("05")).rate).toBe(50);
    await deleteOpportunity(opportunityId);
    expect(await rate("05")).toEqual({ leads: 2, converted: 0, rate: 0 });
    as("manager");
    expect(await restoreOpportunity(opportunityId)).toEqual({ success: true });
    expect((await rate("05")).rate).toBe(50);
    await deleteLead(a);
    expect(await rate("05")).toEqual({ leads: 1, converted: 0, rate: 0 });
    expect(await restoreLead(a)).toEqual({ success: true });
    expect(await rate("05")).toEqual({ leads: 2, converted: 1, rate: 50 });
  });

  it("counts by the day the lead was created and only the leads the user may see", async () => {
    const [june] = await addLeads("06", 1);
    await addLeads("07", 1);
    const [reps] = await addLeads("07", 1, { createdBy: U.rep });
    await convert(june); // converted today, long after both periods
    as("rep");
    await convert(reps);
    expect(await rate("06")).toEqual({ leads: 1, converted: 1, rate: 100 });
    expect(await rate("07")).toEqual({ leads: 1, converted: 0, rate: 0 });
    expect(await rate("07", "rep")).toEqual({ leads: 1, converted: 1, rate: 100 });
  });
});
