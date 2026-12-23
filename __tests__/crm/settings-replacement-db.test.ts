/** Needs a real Postgres (CI integration job): DATABASE_URL must point to a migrated database. */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "admin" } })) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { randomUUID } from "node:crypto";
import { prismadb } from "@/lib/prisma";
import { getSaleStages } from "@/actions/crm/get-sales-stage";
import { getForecastByMonth } from "@/actions/reports/sales";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import { createConfigValue, deleteConfigValue, getConfigValues, updateConfigValue, type CrmConfigType } from "@/app/[locale]/(routes)/admin/crm-settings/_actions/crm-settings";

const NAME = `settings-${randomUUID()}`;
const db = prismadb as any;

// [type, table of the values, table of the records, column of the record]
const TYPES: [CrmConfigType, string, string, string][] = [
  ["industry", "crm_Industry_Type", "crm_Accounts", "industry"],
  ["contactType", "crm_Contact_Types", "crm_Contacts", "contact_type_id"],
  ["leadSource", "crm_Lead_Sources", "crm_Leads", "lead_source_id"],
  ["leadStatus", "crm_Lead_Statuses", "crm_Leads", "lead_status_id"],
  ["leadType", "crm_Lead_Types", "crm_Leads", "lead_type_id"],
  ["opportunityType", "crm_Opportunities_Type", "crm_Opportunities", "type"],
  ["salesStage", "crm_Opportunities_Sales_Stages", "crm_Opportunities", "sales_stage"],
];

const addValue = async (table: string, data: object = {}): Promise<string> => (await db[table].create({ data: { name: `${NAME} ${randomUUID()}`, v: 0, ...data } })).id;

const addRecord = async (table: string, column: string, valueId: string, data: object = {}): Promise<string> => {
  const name = { crm_Accounts: { name: NAME, v: 0 }, crm_Contacts: { last_name: NAME, v: 0 }, crm_Leads: { lastName: NAME, v: 0 }, crm_Opportunities: { name: NAME, v: 0 } }[table];
  return (await db[table].create({ data: { ...name, [column]: valueId, ...data } })).id;
};

beforeAll(() => {
  jest.spyOn(prismadb.users, "findUnique").mockResolvedValue({ id: "admin", role: "admin" } as never);
});

afterAll(async () => {
  await db.crm_Accounts.deleteMany({ where: { name: NAME } });
  await db.crm_Contacts.deleteMany({ where: { last_name: NAME } });
  await db.crm_Leads.deleteMany({ where: { lastName: NAME } });
  await db.crm_Opportunities.deleteMany({ where: { name: NAME } });
  for (const [, values] of TYPES) await db[values].deleteMany({ where: { name: { startsWith: NAME } } });
  await prismadb.$disconnect();
});

describe.each(TYPES)("deleting a used value: %s", (type, values, records, column) => {
  it("moves its records, archived ones too, to the replacement and deletes it", async () => {
    const [old, replacement, other] = [await addValue(values), await addValue(values), await addValue(values)];
    const live = await addRecord(records, column, old);
    const archived = await addRecord(records, column, old, { deletedAt: new Date() });
    const unrelated = await addRecord(records, column, other);
    expect((await getConfigValues(type)).find((v) => v.id === old)).toMatchObject({ usageCount: 2 });

    expect(await deleteConfigValue(type, old, replacement)).toEqual({});

    expect(await db[values].findUnique({ where: { id: old } })).toBeNull();
    const after = await db[records].findMany({ where: { id: { in: [live, archived, unrelated] } } });
    expect(Object.fromEntries(after.map((r: any) => [r.id, r[column]]))).toEqual({ [live]: replacement, [archived]: replacement, [unrelated]: other });
  });

  it("refuses without a replacement, also when only an archived record uses it", async () => {
    const old = await addValue(values);
    await addValue(values);
    const archived = await addRecord(records, column, old, { deletedAt: new Date() });
    expect(await deleteConfigValue(type, old)).toEqual({ error: "replacementRequired" });
    expect((await db[records].findUnique({ where: { id: archived } }))[column]).toBe(old);
  });

  it("changes nothing when the replacement does not exist any more", async () => {
    const old = await addValue(values);
    await addValue(values);
    const record = await addRecord(records, column, old);
    await expect(deleteConfigValue(type, old, randomUUID())).rejects.toThrow();
    expect((await db[records].findUnique({ where: { id: record } }))[column]).toBe(old);
  });
});

describe("deleting a value", () => {
  it("needs no replacement when nothing uses it", async () => {
    const value = await addValue("crm_Industry_Type");
    await addValue("crm_Industry_Type");
    expect(await deleteConfigValue("industry", value)).toEqual({});
    expect(await prismadb.crm_Industry_Type.findUnique({ where: { id: value } })).toBeNull();
  });

  it("never clears the value of a record that is saved with it at the same moment", async () => {
    const value = await addValue("crm_Industry_Type");
    await addValue("crm_Industry_Type");
    let deletion!: Promise<unknown>;
    const account = await prismadb.$transaction(async (tx) => {
      const row = await tx.crm_Accounts.create({ data: { name: NAME, v: 0, industry: value } });
      deletion = deleteConfigValue("industry", value).catch((e) => e);
      await new Promise((resolve) => setTimeout(resolve, 500));   // the delete now waits for this transaction
      return row;
    });
    expect(await deletion).toBeInstanceOf(Error);
    expect((await prismadb.crm_Accounts.findUniqueOrThrow({ where: { id: account.id } })).industry).toBe(value);
  });
});

describe("replacing a sales stage", () => {
  const STAGES = "crm_Opportunities_Sales_Stages";

  it.each([
    ["qualified", null], [null, "qualified"], ["care", "delivery"], ["purchase_order", "care"], ["qualified", "care"],
  ])("refuses when the automation differs: %s to %s", async (from, to) => {
    const [old, replacement] = [await addValue(STAGES, { stage_kind: from }), await addValue(STAGES, { stage_kind: to })];
    const deal = await addRecord("crm_Opportunities", "sales_stage", old);
    expect(await deleteConfigValue("salesStage", old, replacement)).toEqual({ error: "replacementOtherTrigger" });
    expect((await prismadb.crm_Opportunities.findUniqueOrThrow({ where: { id: deal } })).sales_stage).toBe(old);
  });

  it.each([["qualified", "qualified"], ["care", "care"], ["purchase_order", "delivery"], ["pre_sale", null]])(
    "moves the deals and keeps the day they entered the stage: %s to %s",
    async (from, to) => {
      const [old, replacement] = [await addValue(STAGES, { stage_kind: from }), await addValue(STAGES, { stage_kind: to })];
      const entered = new Date("2026-12-01T08:00:00Z");
      const deal = await addRecord("crm_Opportunities", "sales_stage", old, { stage_entered_at: entered });
      expect(await deleteConfigValue("salesStage", old, replacement)).toEqual({});
      expect(await prismadb.crm_Opportunities.findUniqueOrThrow({ where: { id: deal } })).toMatchObject({ sales_stage: replacement, stage_entered_at: entered });
    },
  );
});

describe("the probability of a sales stage", () => {
  const STAGES = "crm_Opportunities_Sales_Stages";

  it("weights the forecast of the deals already in the stage", async () => {
    const name = `${NAME} forecast`;
    await createConfigValue("salesStage", name);
    const stage = (await getConfigValues("salesStage")).find((v) => v.name === name)!;
    for (const budget of [10000, 2500]) await addRecord("crm_Opportunities", "sales_stage", stage.id, { budget, currency: "EUR" });
    await addRecord("crm_Opportunities", "sales_stage", await addValue(STAGES, { probability: 90 }), { budget: 1000, currency: "EUR" });
    const total = async () => {
      const period = { dateFrom: new Date(Date.now() - 3_600_000), dateTo: new Date(Date.now() + 3_600_000) };
      const rows = await getForecastByMonth(period, "EUR", { opportunity: { name: NAME, budget: { gt: 0 } } } as unknown as ReportScope);
      return rows.at(-1);
    };
    const all = { name: "total", deals: 3, budget: 13500 };

    // 1,000 × 90% in the other stage; 12,500 in this one.
    expect(await total()).toEqual({ ...all, weighted: 900, notWeighted: 12500 });
    await updateConfigValue("salesStage", stage.id, name, null, 40);
    expect(await total()).toEqual({ ...all, weighted: 5900, notWeighted: 0 }); // + 12,500 × 40%
    await updateConfigValue("salesStage", stage.id, name, null, 0);
    expect(await total()).toEqual({ ...all, weighted: 900, notWeighted: 0 });
    await updateConfigValue("salesStage", stage.id, name, null, null);
    expect(await total()).toEqual({ ...all, weighted: 900, notWeighted: 12500 });
  });

  it("sorts the columns of the board, by name when it is the same and last when it is not set", async () => {
    const add = async (letter: string, probability: number | null) => {
      await createConfigValue("salesStage", `${NAME} board ${letter}`, null, probability);
    };
    await add("D", null);
    await add("C", 50);
    await add("A", 50);
    await add("B", 20);
    await add("E", 0);
    const order = async () => (await getSaleStages()).filter((s) => s.name.startsWith(`${NAME} board`)).map((s) => s.name.slice(-1)).join("");
    expect(await order()).toBe("EBACD");
    const b = (await getSaleStages()).find((s) => s.name === `${NAME} board B`)!;
    await updateConfigValue("salesStage", b.id, b.name, null, 50);
    expect(await order()).toBe("EABCD");
  });
});
