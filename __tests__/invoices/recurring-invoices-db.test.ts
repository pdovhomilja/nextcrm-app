/**
 * Recurring invoices on a real Postgres, through the real actions, job and page queries. Only the session, the
 * clock, Inngest and what issuing sends outside are replaced. DB-backed: CI runs it in the integration job.
 *
 * Dates are read off a calendar and amounts are worked out by hand. 2027 is not a leap year.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { createFunction: (_config: unknown, handler: unknown) => handler } }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: async () => "1" }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: async () => Buffer.from("pdf") }));
jest.mock("@/lib/invoices/storage", () => ({ getInvoiceLogo: jest.fn(), uploadInvoicePdf: async () => "invoice.pdf" }));

import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";
import {
  createInvoiceSchedule,
  deleteInvoiceSchedule,
  setInvoiceSchedulePaused,
  updateInvoiceSchedule,
} from "@/actions/invoices/invoice-schedules";
import { cancelInvoice } from "@/actions/invoices/cancel-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { DELETE } from "@/app/api/admin/invoices/tax-rates/[id]/route";
import {
  getScheduleById,
  getScheduleFrequency,
  getSchedules,
} from "@/app/[locale]/(routes)/invoices/data/get-schedules";
import { runSchedules, SCHEDULE_PROBLEMS } from "@/lib/invoices/schedules";
import en from "@/locales/en.json";
import { invoicesRecurring } from "@/inngest/functions/invoices/recurring";

const tag = randomUUID().slice(0, 8);
const USERS = { owner: randomUUID(), other: randomUUID(), boss: randomUUID(), admin: randomUUID(), partner: randomUUID() };
type Who = keyof typeof USERS;
const accounts: string[] = [];
const VAT_21 = randomUUID();
const VAT_12 = randomUUID();
const CURRENCY = "ZQX";
// Set here: if beforeAll fails, the cleanup still runs, and an undefined id in it would match every row
const seriesId = randomUUID();
let productId = randomUUID();
let accountId: string;

const as = (who: Who | null) =>
  jest.mocked(getSession).mockResolvedValue((who && { user: { id: USERS[who] } }) as never);

/** Runs `fn` with the clock at `now`. Only Date is replaced, so the database driver keeps its timers. */
async function at<T>(now: string, fn: () => Promise<T>): Promise<T> {
  jest.useFakeTimers({
    now: new Date(now),
    doNotFake: ["hrtime", "nextTick", "performance", "queueMicrotask", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
  });
  try {
    return await fn();
  } finally {
    jest.useRealTimers();
  }
}

type Job = (args: { step: { run: (name: string, fn: () => unknown) => unknown } }) => Promise<{ due: number; created: number; failed: string[] }>;
/** Of the schedules the job has found, the ones of these tests: a developer's database may hold others that are due. */
async function ownSchedules(ids: string[]) {
  const own = await prismadb.invoice_Schedules.findMany({ where: { id: { in: ids }, accountId: { in: accounts } }, select: { id: true } });
  return ids.filter((id) => own.some((schedule) => schedule.id === id));
}
const job = () =>
  (invoicesRecurring as unknown as Job)({
    step: {
      run: async (_name, fn) => {
        const result = JSON.parse(JSON.stringify(await fn())); // as Inngest hands it over
        return Array.isArray(result) ? ownSchedules(result) : result; // only the step that finds them gives a list
      },
    },
  });
const at5 = (day: string) => `${day}T05:00:00Z`;
const runOn = (day: string) => at(at5(day), job);

/** Runs the job on every day from `from` to `to`. */
async function runDaily(from: string, to: string) {
  for (let day = new Date(from); day <= new Date(to); day.setUTCDate(day.getUTCDate() + 1)) {
    await runOn(day.toISOString().slice(0, 10));
  }
}

const line = (data: object = {}) => ({
  position: 0, description: "Support", quantity: 1, unitPrice: 100, discountPercent: 0, taxRateId: VAT_21, ...data,
});
const template = (data: object = {}) => ({
  seriesId, currency: "USD", frequency: "MONTHLY", startDate: "2027-01-31", endDate: null, lineItems: [line()], ...data,
});

/** Creates a schedule on 1 January 2027, as its owner. */
async function schedule(data: object = {}, today = "2027-01-01"): Promise<string> {
  as("owner");
  const result = await at(at5(today), () => createInvoiceSchedule({ ...template(), accountId, ...data }));
  if ("error" in result) throw new Error(result.error);
  return result.id;
}

const read = async (id: string) => {
  const { nextRunDate, paused, lastProblem, createdBy } = await prismadb.invoice_Schedules.findUniqueOrThrow({ where: { id } });
  return { next: nextRunDate?.toISOString().slice(0, 10) ?? null, paused, problem: lastProblem, createdBy };
};
const invoicesOf = (scheduleId: string) =>
  prismadb.invoices.findMany({
    where: { scheduleId },
    orderBy: { scheduledFor: "asc" },
    include: { lineItems: { orderBy: { position: "asc" } }, activity: true, payments: true },
  });
/** The dates the schedule has invoices for. */
const datesOf = async (scheduleId: string) =>
  (await invoicesOf(scheduleId)).map(({ scheduledFor }) => scheduledFor!.toISOString().slice(0, 10));

async function account(data: object = {}) {
  const { id } = await prismadb.crm_Accounts.create({
    data: { v: 0, name: `Customer ${tag}`, assigned_to: USERS.owner, createdBy: USERS.owner, ...data },
  });
  accounts.push(id);
  return id;
}

beforeAll(async () => {
  await prismadb.currency.upsert({ where: { code: "USD" }, update: {}, create: { code: "USD", name: "US Dollar", symbol: "$" } });
  await prismadb.currency.create({ data: { code: CURRENCY, name: tag, symbol: "Z", isEnabled: false } });
  await prismadb.users.createMany({
    data: (Object.keys(USERS) as Who[]).map((who) => ({
      id: USERS[who], email: `${who}-${tag}@recurring.test`, name: who, userStatus: "ACTIVE" as const,
      role: ({ boss: "manager", admin: "admin", partner: "partner" } as const)[who as "boss"] ?? ("user" as const),
    })),
  });
  await prismadb.invoice_TaxRates.createMany({
    data: [{ id: VAT_21, name: `21 ${tag}`, rate: 21 }, { id: VAT_12, name: `12 ${tag}`, rate: 12 }],
  });
  await prismadb.invoice_Series.create({ data: { id: seriesId, name: tag, prefixTemplate: `R${tag}-{YYYY}-{####}` } });
});

beforeEach(async () => {
  productId = randomUUID();
  accountId = await account({ partnerUserId: USERS.partner });
  await prismadb.crm_Products.create({
    data: { id: productId, name: `Product ${tag}`, type: "SERVICE", unit_price: 500, currency: "USD", createdBy: USERS.owner },
  });
  // One row for the whole app, and other suites share this database
  const settings = { baseCurrency: "USD", defaultDueDays: 14, defaultSeriesId: seriesId, bankName: "Bank", iban: "CZ65", swift: "SWFT" };
  jest.spyOn(prismadb.invoice_Settings, "findFirst").mockImplementation((async (args?: { select?: object }) =>
    Object.fromEntries(Object.entries(settings).filter(([key]) => !args?.select || key in args.select))) as never);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await deleteInvoices({ accountId: { in: accounts }, originalInvoiceId: { not: null } });
  await deleteInvoices({ accountId: { in: accounts } });
  await prismadb.invoice_Schedules.deleteMany({ where: { accountId: { in: accounts } } });
  await prismadb.crm_Products.deleteMany({ where: { id: productId } });
});

afterAll(async () => {
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: accounts } } });
  // deleteMany: one that is missing after a failed beforeAll must not stop the rest
  await prismadb.invoice_Series.deleteMany({ where: { id: seriesId } });
  await prismadb.currency.deleteMany({ where: { code: CURRENCY, name: tag } }); // not one that was there before
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(USERS) } } });
  // The tax rates stay, switched off: a parallel suite may have picked one for its own invoices
  await prismadb.invoice_TaxRates.updateMany({ where: { id: { in: [VAT_21, VAT_12] } }, data: { active: false } });
  await prismadb.$disconnect();
});

describe("these tests", () => {
  it("run the job only on their own schedules", async () => {
    const id = await schedule({ startDate: "2027-01-04" });
    accounts.splice(accounts.indexOf(accountId), 1); // now it is one that was in the database before
    try {
      expect(await runOn("2029-01-02")).toEqual({ due: 0, created: 0, failed: [] });
      expect(await datesOf(id)).toEqual([]);
      expect(await read(id)).toMatchObject({ next: "2027-01-04", problem: null });
    } finally {
      accounts.push(accountId);
    }
  });
});

describe("the job", () => {
  it("creates one draft per month, on the last day where the 31st is missing", async () => {
    const id = await schedule();
    expect((await read(id)).next).toBe("2027-01-31");

    await runDaily("2027-01-28", "2027-02-02");
    expect(await datesOf(id)).toEqual(["2027-01-31"]);
    expect((await read(id)).next).toBe("2027-02-28");

    await runDaily("2027-02-26", "2027-04-01");
    expect(await datesOf(id)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect((await read(id)).next).toBe("2027-04-30");
  });

  it("copies the template, computes the amounts and leaves the rest of the invoice empty", async () => {
    // 3 × 49.99 = 149.97, less 10% = 134.973 → 134.97; 21% of it = 28.3437 → 28.34; together 163.31
    // 1 × 200, 12% = 24, together 224
    const id = await schedule({
      publicNotes: "Thank you", internalNotes: "Contract 7",
      lineItems: [
        line({ quantity: 3, unitPrice: 49.99, discountPercent: 10, productId }),
        line({ position: 1, description: "Hosting", unitPrice: 200, taxRateId: VAT_12 }),
      ],
    });
    expect(await runOn("2027-01-31")).toEqual({ due: 1, created: 1, failed: [] });

    const [invoice] = await invoicesOf(id);
    const { id: invoiceId, createdAt: _c, updatedAt: _u, lineItems, activity, ...rest } = JSON.parse(JSON.stringify(invoice));
    expect(rest).toEqual({
      type: "INVOICE", status: "DRAFT", scheduleId: id, scheduledFor: "2027-01-31T00:00:00.000Z",
      createdBy: USERS.owner, accountId, seriesId, currency: "USD",
      subtotal: "334.97", discountTotal: "15", vatTotal: "52.34", grandTotal: "387.31", balanceDue: "387.31", paidTotal: "0",
      publicNotes: "Thank you", internalNotes: "Contract 7", bankName: "Bank", iban: "CZ65", swift: "SWFT",
      number: null, numberOverridden: false, issueDate: null, taxableSupplyDate: null, dueDate: null,
      variableSymbol: null, bankAccount: null, billingSnapshot: null, baseCurrency: null, fxRateToBase: null,
      originalInvoiceId: null, pdfLanguage: null, pdfStorageKey: null, pdfGeneratedAt: null,
      reminderCount: 0, lastReminderAt: null, lastReminderDay: null, remindersPaused: false, payments: [],
    });
    expect(lineItems).toEqual([
      {
        id: expect.any(String), invoiceId, position: 0, productId, description: "Support", quantity: "3", unitPrice: "49.99",
        discountPercent: "10", taxRateId: VAT_21, taxRateSnapshot: null,
        unitCode: null, vatCategory: null, exemptionReason: null, vatexCode: null,
        lineSubtotal: "134.97", lineVat: "28.34", lineTotal: "163.31",
      },
      {
        id: expect.any(String), invoiceId, position: 1, productId: null, description: "Hosting", quantity: "1", unitPrice: "200",
        discountPercent: "0", taxRateId: VAT_12, taxRateSnapshot: null,
        unitCode: null, vatCategory: null, exemptionReason: null, vatexCode: null,
        lineSubtotal: "200", lineVat: "24", lineTotal: "224",
      },
    ]);
    expect(activity).toEqual([
      expect.objectContaining({ actorId: null, action: "CREATED_BY_SCHEDULE", meta: { scheduleId: id, scheduledFor: "2027-01-31" } }),
    ]);
  });

  it("takes no number until someone issues the draft, and the due date then counts from the issue date", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    const [draft] = await invoicesOf(id);
    const series = () => prismadb.invoice_Series.findUniqueOrThrow({ where: { id: seriesId } });
    expect((await series()).counter).toBe(0);

    as("owner");
    await at("2027-02-20T10:00:00Z", () => issueInvoice({ invoiceId: draft.id }));
    const [issued] = await invoicesOf(id);
    expect(issued).toMatchObject({
      status: "ISSUED", number: `R${tag}-2027-0001`,
      issueDate: new Date("2027-02-20T00:00:00Z"), dueDate: new Date("2027-03-06T00:00:00Z"), // 14 days
    });
  });

  it("goes by the day in Prague", async () => {
    const winter = await schedule();
    await at("2027-01-30T22:59:00Z", job);
    expect(await datesOf(winter)).toEqual([]);
    await at("2027-01-30T23:00:00Z", job);
    expect(await datesOf(winter)).toEqual(["2027-01-31"]);

    const summer = await schedule({ startDate: "2027-07-01" });
    await at("2027-06-30T21:59:00Z", job);
    expect(await datesOf(summer)).toEqual([]);
    await at("2027-06-30T22:00:00Z", job);
    expect(await datesOf(summer)).toEqual(["2027-07-01"]);
  });

  it.each([["WEEKLY", "2027-02-07"], ["QUARTERLY", "2027-04-30"], ["YEARLY", "2028-01-31"]])("%s: the next date is %s", async (frequency, next) => {
    const id = await schedule({ frequency });
    await runOn("2027-01-31");
    expect((await read(id)).next).toBe(next);
  });

  it("catches up after days without a run: one draft for each date", async () => {
    const id = await schedule({ frequency: "WEEKLY", startDate: "2027-01-04" });
    await runOn("2027-01-04");
    expect(await runOn("2027-01-27")).toEqual({ due: 1, created: 3, failed: [] });
    expect(await datesOf(id)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
    expect((await read(id)).next).toBe("2027-02-01");
  });

  it("ends after the end date", async () => {
    const id = await schedule({ endDate: "2027-02-28" });
    await runDaily("2027-01-31", "2027-02-01");
    await runDaily("2027-02-28", "2027-03-01");
    await runOn("2027-03-31");
    expect(await datesOf(id)).toEqual(["2027-01-31", "2027-02-28"]);
    expect((await read(id)).next).toBeNull();
  });
});

describe("one invoice per date", () => {
  it("creates nothing more when it runs again on the same day", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    expect(await runOn("2027-01-31")).toEqual({ due: 0, created: 0, failed: [] });
    expect(await datesOf(id)).toEqual(["2027-01-31"]);
  });

  it("creates one draft per date when five runs overlap", async () => {
    const id = await schedule({ frequency: "WEEKLY", startDate: "2027-01-04" });
    const runs = await at(at5("2027-01-12"), () => Promise.all([1, 2, 3, 4, 5].map(job)));
    expect(runs.reduce((sum, { created }) => sum + created, 0)).toBe(2);
    expect(runs.flatMap(({ failed }) => failed)).toEqual([]);
    expect(await datesOf(id)).toEqual(["2027-01-04", "2027-01-11"]);
    expect(await read(id)).toMatchObject({ next: "2027-01-18", problem: null });
  });

  it("is refused by the database too, even if the schedule was set back", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    await prismadb.invoice_Schedules.update({ where: { id }, data: { nextRunDate: new Date("2027-01-31T00:00:00Z") } });
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await runOn("2027-01-31")).toEqual({ due: 1, created: 0, failed: [id] });
    expect(await datesOf(id)).toEqual(["2027-01-31"]);
  });

  it("creates nothing for a schedule paused or deleted after the job had listed it", async () => {
    const [paused, deleted] = [await schedule(), await schedule()];
    await setInvoiceSchedulePaused(paused, true);
    await deleteInvoiceSchedule(deleted);
    expect(await runSchedules([paused, deleted], new Date(at5("2027-01-31")))).toEqual({ created: 0, failed: [] });
    expect([...(await datesOf(paused)), ...(await datesOf(deleted))]).toEqual([]);
  });

  it("does not replace a draft that was cancelled", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    as("owner");
    await cancelInvoice((await invoicesOf(id))[0].id);
    await runOn("2027-02-01");
    expect((await invoicesOf(id)).map(({ status }) => status)).toEqual(["CANCELLED"]);
  });

  it("does not count a duplicate as an invoice of the schedule", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    as("owner");
    const copy = await duplicateInvoice((await invoicesOf(id))[0].id);
    expect(copy).toMatchObject({ scheduleId: null, scheduledFor: null });
  });
});

describe("a schedule that cannot go on", () => {
  it("does not stop the others, creates nothing half, and catches up once it is corrected", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const before = await schedule({ startDate: "2027-01-29" });
    // More than an amount can hold, so Postgres refuses the invoice
    const broken = await schedule({ startDate: "2027-01-30", lineItems: [line({ quantity: 9_999_999_999, unitPrice: 9_999_999 })] });
    const after = await schedule();
    expect(await runOn("2027-01-31")).toEqual({ due: 3, created: 2, failed: [broken] });
    expect([await datesOf(before), await datesOf(broken), await datesOf(after)]).toEqual([["2027-01-29"], [], ["2027-01-31"]]);
    expect(await read(broken)).toMatchObject({ next: "2027-01-30", paused: false, problem: "FAILED" });

    as("owner");
    await at(at5("2027-02-02"), () => updateInvoiceSchedule(broken, template({ startDate: "2027-01-30" })));
    expect(await read(broken)).toMatchObject({ next: "2027-01-30", problem: null });
    await runOn("2027-02-03");
    expect(await datesOf(broken)).toEqual(["2027-01-30"]);
  });

  it("has a text for every reason", () => {
    expect(Object.keys(en.InvoicesPage.recurring.problems)).toEqual([...SCHEDULE_PROBLEMS]);
  });

  const set = {
    rate: (active: boolean) => prismadb.invoice_TaxRates.update({ where: { id: VAT_12 }, data: { active } }),
    series: (active: boolean) => prismadb.invoice_Series.update({ where: { id: seriesId }, data: { active } }),
    currency: (isEnabled: boolean) => prismadb.currency.update({ where: { code: CURRENCY }, data: { isEnabled } }),
    account: (ok: boolean) =>
      prismadb.crm_Accounts.update({ where: { id: accountId }, data: { assigned_to: USERS[ok ? "owner" : "other"], createdBy: USERS[ok ? "owner" : "other"] } }),
    owner: (ok: boolean) => prismadb.users.update({ where: { id: USERS.owner }, data: { userStatus: ok ? "ACTIVE" : "INACTIVE" } }),
  };
  it.each<[string, keyof typeof set]>([
    ["TAX_RATE_INACTIVE", "rate"],
    ["SERIES_INACTIVE", "series"],
    ["CURRENCY_DISABLED", "currency"],
    ["OWNER_NO_ACCESS", "account"],
    ["OWNER_NO_ACCESS", "owner"],
  ])("waits with %s (%s), and catches up once that is put right", async (problem, what) => {
    await set.currency(true);
    const id = await schedule({ currency: CURRENCY, lineItems: [line(), line({ position: 1, taxRateId: VAT_12 })] });
    try {
      await set[what](false);
      await runOn("2027-01-31");
      await runOn("2027-02-28");
      expect(await datesOf(id)).toEqual([]);
      expect(await read(id)).toMatchObject({ next: "2027-01-31", paused: false, problem });
    } finally {
      await set[what](true);
    }
    await runOn("2027-03-01");
    expect(await datesOf(id)).toEqual(["2027-01-31", "2027-02-28"]);
    expect(await read(id)).toMatchObject({ next: "2027-03-31", problem: null });
  });

  it("is paused when the account is archived, so restoring it brings no pile of drafts", async () => {
    const id = await schedule();
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { deletedAt: new Date() } });
    await runOn("2027-01-31");
    expect(await read(id)).toMatchObject({ paused: true, problem: "ACCOUNT_ARCHIVED" });

    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { deletedAt: null } });
    await runOn("2027-06-05");
    as("owner");
    await at(at5("2027-06-06"), () => setInvoiceSchedulePaused(id, false));
    expect(await read(id)).toMatchObject({ paused: false, problem: null, next: "2027-06-30" });
    await runOn("2027-06-06");
    expect(await datesOf(id)).toEqual([]);
  });

  it("goes on without a series that was deleted: issuing then uses the default one", async () => {
    const { id: gone } = await prismadb.invoice_Series.create({ data: { name: `Gone ${tag}`, prefixTemplate: `G${tag}-{####}` } });
    const id = await schedule({ seriesId: gone });
    await prismadb.invoice_Series.delete({ where: { id: gone } });
    await runOn("2027-01-31");
    const [draft] = await invoicesOf(id);
    expect(draft.seriesId).toBeNull();
    expect((await read(id)).problem).toBeNull();

    as("owner");
    await at("2027-02-20T10:00:00Z", () => issueInvoice({ invoiceId: draft.id }));
    expect((await invoicesOf(id))[0].number).toMatch(new RegExp(`^R${tag}-2027-`));
  });

  it("goes on with an archived product: the text and the price are in the schedule", async () => {
    const id = await schedule({ lineItems: [line({ productId })] });
    await prismadb.crm_Products.update({ where: { id: productId }, data: { status: "ARCHIVED", deletedAt: new Date(), name: "Old", unit_price: 1 } });
    await runOn("2027-01-31");
    const [invoice] = await invoicesOf(id);
    expect(invoice.lineItems[0]).toMatchObject({ productId, description: "Support" });
    expect(Number(invoice.grandTotal)).toBe(121);
  });
});

describe("missed dates when it is edited", () => {
  /** A weekly schedule from Monday 4 January 2027 with a tax rate that is off, tried by the job on `days`. */
  async function blocked(days: string[], data: object = {}) {
    const id = await schedule({ frequency: "WEEKLY", startDate: "2027-01-04", lineItems: [line({ taxRateId: VAT_12 })], ...data });
    await prismadb.invoice_TaxRates.update({ where: { id: VAT_12 }, data: { active: false } });
    for (const day of days) await runOn(day);
    expect(await datesOf(id)).toEqual([]);
    expect(await read(id)).toMatchObject({ next: "2027-01-04", problem: "TAX_RATE_INACTIVE" });
    return id;
  }
  afterEach(() => prismadb.invoice_TaxRates.updateMany({ where: { id: VAT_12 }, data: { active: true } }));

  /** Saves it with a tax rate that is on, on the day the form was opened unless `data` has another `formDay`. */
  const save = (id: string, now: string, data: object = {}) =>
    at(now, () => updateInvoiceSchedule(id, template({ frequency: "WEEKLY", startDate: "2027-01-04", formDay: now.slice(0, 10), ...data })));

  // Monday 1 January 2029 is 104 weeks after Monday 4 January 2027: 105 dates
  it("two years of a weekly one: 105 drafts, if the user does not skip them", async () => {
    const id = await blocked(["2027-01-04", "2028-02-29", "2029-01-01"]);
    expect(await save(id, at5("2029-01-02"), { skipMissed: false })).toEqual({ id });
    expect(await runOn("2029-01-03")).toEqual({ due: 1, created: 105, failed: [] });
    const dates = await datesOf(id);
    expect([dates.length, dates[0], dates[104]]).toEqual([105, "2027-01-04", "2029-01-01"]);
    expect((await read(id)).next).toBe("2029-01-08");
  });

  it("two years of a weekly one: none, if the user skips them, and it goes on with the next date", async () => {
    const id = await blocked(["2027-01-04", "2028-02-29", "2029-01-01"]);
    expect(await save(id, at5("2029-01-02"), { skipMissed: true })).toEqual({ id });
    expect(await read(id)).toMatchObject({ next: "2029-01-08", problem: null, paused: false });
    expect(await runOn("2029-01-03")).toEqual({ due: 0, created: 0, failed: [] });
    await runOn("2029-01-08");
    expect(await datesOf(id)).toEqual(["2029-01-08"]);
  });

  it("without a choice they get their drafts: a skipped date cannot be brought back", async () => {
    const id = await blocked(["2027-01-04"]);
    await save(id, at5("2027-01-13"));
    await runOn("2027-01-14");
    expect(await datesOf(id)).toEqual(["2027-01-04", "2027-01-11"]);
  });

  it("skipping leaves the invoices it has, and a date that is still to come", async () => {
    const id = await schedule({ frequency: "WEEKLY", startDate: "2027-01-04" });
    await runOn("2027-01-04");
    as("owner");
    await save(id, at5("2027-01-05"), { skipMissed: true });
    expect((await read(id)).next).toBe("2027-01-11");
    await save(id, at5("2027-01-27"), { skipMissed: true }); // the job did not run since
    expect((await read(id)).next).toBe("2027-02-01");
    await runOn("2027-02-01");
    expect(await datesOf(id)).toEqual(["2027-01-04", "2027-02-01"]);
  });

  it("today's date is not a missed one, by the day in Prague", async () => {
    const id = await blocked(["2027-01-04"]);
    await save(id, "2027-01-11T22:59:00Z", { skipMissed: true });
    expect((await read(id)).next).toBe("2027-01-11");
    await save(id, "2027-01-11T23:00:00Z", { skipMissed: true, formDay: "2027-01-12" });
    expect((await read(id)).next).toBe("2027-01-18");
  });

  it("skipping keeps the rhythm: the 31st, or the last day of a shorter month", async () => {
    const id = await schedule();
    as("owner");
    await at(at5("2027-06-05"), () => updateInvoiceSchedule(id, template({ skipMissed: true, formDay: "2027-06-05" })));
    expect((await read(id)).next).toBe("2027-06-30");
    await runOn("2027-06-30");
    expect((await read(id)).next).toBe("2027-07-31");
  });

  it("with an end date that has passed: the drafts up to it, or none and it ends", async () => {
    const data = { endDate: "2027-01-18" };
    const [create, skip] = [await blocked(["2027-01-04"], data), await blocked(["2027-01-04"], data)];
    await save(create, at5("2027-03-01"), data);
    await save(skip, at5("2027-03-01"), { ...data, skipMissed: true });
    expect((await read(skip)).next).toBeNull();
    await runOn("2027-03-02");
    expect(await datesOf(create)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18"]);
    expect((await read(create)).next).toBeNull();
    expect(await datesOf(skip)).toEqual([]);
  });

  it("a manager who takes it over has the same choice", async () => {
    const id = await blocked(["2027-01-04"]);
    await prismadb.users.update({ where: { id: USERS.owner }, data: { userStatus: "INACTIVE" } });
    try {
      as("boss");
      await save(id, at5("2027-02-03"), { skipMissed: true });
    } finally {
      await prismadb.users.update({ where: { id: USERS.owner }, data: { userStatus: "ACTIVE" } });
    }
    expect(await read(id)).toMatchObject({ next: "2027-02-08", problem: null, createdBy: USERS.boss });
  });

  it("a paused one stays paused, and resuming skips them as before", async () => {
    const id = await blocked(["2027-01-04"]);
    await setInvoiceSchedulePaused(id, true);
    await save(id, at5("2027-02-03"));
    expect(await read(id)).toMatchObject({ next: "2027-01-04", paused: true });
    await at(at5("2027-02-04"), () => setInvoiceSchedulePaused(id, false));
    expect(await read(id)).toMatchObject({ next: "2027-02-08", paused: false });
  });

  it("two people save at once with different choices: skipped, whoever is first", async () => {
    for (const choices of [[true, false], [false, true]]) {
      const id = await blocked(["2027-01-04"]);
      await at(at5("2027-02-03"), () =>
        Promise.all(choices.map((skipMissed) => updateInvoiceSchedule(id, template({ frequency: "WEEKLY", startDate: "2027-01-04", skipMissed, formDay: "2027-02-03" })))));
      expect((await read(id)).next).toBe("2027-02-08");
    }
  });

  it("skipping after the job has created the drafts changes nothing", async () => {
    const id = await blocked(["2027-01-04"]);
    await save(id, at5("2027-01-12"));
    await runOn("2027-01-13");
    await save(id, at5("2027-01-13"), { skipMissed: true });
    expect(await datesOf(id)).toEqual(["2027-01-04", "2027-01-11"]);
    expect((await read(id)).next).toBe("2027-01-18");
  });

  it("takes only yes or no from the browser", async () => {
    const id = await blocked(["2027-01-04"]);
    for (const skipMissed of ["2027-01-11", 3, null]) {
      await expect(save(id, at5("2027-02-03"), { skipMissed })).rejects.toThrow();
    }
    expect((await read(id)).next).toBe("2027-01-04");
  });

  // All Mondays: 4, 11, 18 and 25 January, 1 February 2027
  describe("in a form that was opened on an earlier day", () => {
    const AFTER_MIDNIGHT = "2027-01-11T23:30:00Z"; // 12 January, 00:30 in Prague
    const skipFrom = (formDay: unknown, data: object = {}) => ({ skipMissed: true, formDay, ...data });

    it("saved after midnight, the date it was showing as the next one gets its invoice", async () => {
      const id = await blocked(["2027-01-04"]);
      await save(id, AFTER_MIDNIGHT, skipFrom("2027-01-11"));
      expect((await read(id)).next).toBe("2027-01-11");
      await runOn("2027-01-12");
      expect(await datesOf(id)).toEqual(["2027-01-11"]);
      expect((await read(id)).next).toBe("2027-01-18");
    });

    it("that date being the last one, it still gets its invoice, and then it ends", async () => {
      const id = await blocked(["2027-01-04"], { endDate: "2027-01-11" });
      await save(id, AFTER_MIDNIGHT, skipFrom("2027-01-11", { endDate: "2027-01-11" }));
      await runOn("2027-01-12");
      expect(await datesOf(id)).toEqual(["2027-01-11"]);
      expect((await read(id)).next).toBeNull();
    });

    it("saved weeks later, only the dates it was showing as missed are skipped", async () => {
      const id = await blocked(["2027-01-04"]);
      await save(id, at5("2027-02-03"), skipFrom("2027-01-12"));
      await runOn("2027-02-04");
      expect(await datesOf(id)).toEqual(["2027-01-18", "2027-01-25", "2027-02-01"]);
    });

    it("a day before the first missed date skips nothing", async () => {
      const id = await blocked(["2027-01-04"]);
      await save(id, at5("2027-01-13"), skipFrom("2000-01-01"));
      expect((await read(id)).next).toBe("2027-01-04");
    });

    it("a day after today counts as today, by the day in Prague: only missed dates can be skipped", async () => {
      const id = await blocked(["2027-01-04"]);
      for (const formDay of ["2027-01-12", "2199-12-31"]) {
        await save(id, "2027-01-11T22:59:00Z", skipFrom(formDay));
        expect((await read(id)).next).toBe("2027-01-11");
      }
    });

    it("no day, or one that does not exist, is refused and changes nothing", async () => {
      const id = await blocked(["2027-01-04"]);
      for (const formDay of [undefined, null, "", "2027-02-30", "11.1.2027", "2027-01-11T00:00:00Z", 20270111]) {
        await expect(save(id, AFTER_MIDNIGHT, skipFrom(formDay, { publicNotes: "New" }))).rejects.toThrow();
      }
      expect(await read(id)).toMatchObject({ next: "2027-01-04", problem: "TAX_RATE_INACTIVE" });
      expect((await prismadb.invoice_Schedules.findUniqueOrThrow({ where: { id } })).publicNotes).toBeNull();
    });

    it("no date gets a second invoice if the job has created the drafts meanwhile", async () => {
      const id = await blocked(["2027-01-04"]);
      await prismadb.invoice_TaxRates.update({ where: { id: VAT_12 }, data: { active: true } });
      await runOn("2027-01-12");
      for (const formDay of ["2027-01-11", "2027-01-04"]) {
        await save(id, at5("2027-01-12"), skipFrom(formDay));
        expect((await read(id)).next).toBe("2027-01-18");
      }
      expect(await runOn("2027-01-18")).toEqual({ due: 1, created: 1, failed: [] });
      expect(await datesOf(id)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18"]);
    });

    it("two people save, one form from before midnight and one from after: the later day counts, whoever is first", async () => {
      for (const days of [["2027-01-11", "2027-01-12"], ["2027-01-12", "2027-01-11"]]) {
        const id = await blocked(["2027-01-04"]);
        for (const formDay of days) await save(id, AFTER_MIDNIGHT, skipFrom(formDay));
        expect((await read(id)).next).toBe("2027-01-18");
      }
    });

    it("the day brings no invoices for the past when it goes on from today: with another rhythm, or after it had ended", async () => {
      const rhythm = await blocked(["2027-01-04"]);
      await save(rhythm, at5("2027-01-13"), skipFrom("2000-01-01", { startDate: "2027-01-05" })); // Tuesdays
      expect((await read(rhythm)).next).toBe("2027-01-19");

      const ended = await schedule({ frequency: "WEEKLY", startDate: "2027-01-04" });
      await runOn("2027-01-04");
      await save(ended, at5("2027-01-05"), { endDate: "2027-01-10" });
      expect((await read(ended)).next).toBeNull();
      await save(ended, at5("2027-01-27"), skipFrom("2027-01-05"));
      expect((await read(ended)).next).toBe("2027-02-01");
    });

    it("creating the drafts does not depend on the day", async () => {
      const id = await blocked(["2027-01-04"]);
      await save(id, AFTER_MIDNIGHT, { skipMissed: false, formDay: "2027-01-11" });
      expect((await read(id)).next).toBe("2027-01-04");
    });
  });
});

describe("pause and resume", () => {
  it("skips the dates that pass during the pause", async () => {
    const id = await schedule({ frequency: "WEEKLY", startDate: "2027-01-04" });
    await runOn("2027-01-04");
    as("owner");
    await at(at5("2027-01-05"), () => setInvoiceSchedulePaused(id, true));
    await runDaily("2027-01-05", "2027-02-02");
    expect(await datesOf(id)).toEqual(["2027-01-04"]);

    await at(at5("2027-02-03"), () => setInvoiceSchedulePaused(id, false)); // a Wednesday
    expect((await read(id)).next).toBe("2027-02-08");
    await runDaily("2027-02-03", "2027-02-08");
    expect(await datesOf(id)).toEqual(["2027-01-04", "2027-02-08"]);
  });

  it("resumed on one of its dates, still creates that invoice, but never one it has", async () => {
    const id = await schedule();
    const pauseAndResume = (day: string) => at(at5(day), async () => {
      as("owner");
      await setInvoiceSchedulePaused(id, true);
      await setInvoiceSchedulePaused(id, false);
    });
    await pauseAndResume("2027-01-31");
    expect((await read(id)).next).toBe("2027-01-31");
    await runOn("2027-01-31");
    await pauseAndResume("2027-01-31");
    expect((await read(id)).next).toBe("2027-02-28");
  });

  it("ends when the end date passes during the pause", async () => {
    const id = await schedule({ endDate: "2027-02-28" });
    as("owner");
    await at(at5("2027-01-05"), () => setInvoiceSchedulePaused(id, true));
    await at(at5("2027-03-01"), () => setInvoiceSchedulePaused(id, false));
    expect((await read(id)).next).toBeNull();
  });

  it("resuming a schedule that is not paused does not drop a date that waits for its invoice", async () => {
    const id = await schedule();
    as("owner");
    await at(at5("2027-02-05"), () => setInvoiceSchedulePaused(id, false));
    await runOn("2027-02-05");
    expect(await datesOf(id)).toEqual(["2027-01-31"]);
  });
});

describe("creating and changing", () => {
  it("a start date in the past sets the rhythm and creates no invoices for the past", async () => {
    const id = await schedule({ startDate: "2026-08-31" }, "2027-02-10");
    await runOn("2027-02-10");
    expect(await datesOf(id)).toEqual([]);
    expect((await read(id)).next).toBe("2027-02-28");
  });

  it("starting today, the invoice comes with the next run", async () => {
    const id = await schedule({ startDate: "2027-01-01" });
    await runOn("2027-01-02");
    expect(await datesOf(id)).toEqual(["2027-01-01"]);
  });

  it("refuses a schedule without any date, and impossible dates", async () => {
    as("owner");
    const create = (data: object) => at(at5("2027-02-10"), () => createInvoiceSchedule({ ...template(data), accountId }));
    expect(await create({ endDate: "2027-02-09" })).toEqual({ error: "NO_DATES" });
    await expect(create({ endDate: "2027-01-30" })).rejects.toThrow("before the start date");
    await expect(create({ startDate: "2027-02-30" })).rejects.toThrow();
    await expect(create({ frequency: "DAILY" })).rejects.toThrow();
    await expect(create({ lineItems: [] })).rejects.toThrow("At least one line item");
    expect(await prismadb.invoice_Schedules.count({ where: { accountId } })).toBe(0);
  });

  it("new prices and a new tax rate count from the next invoice", async () => {
    const id = await schedule({ lineItems: [line({ taxRateId: VAT_12 })] });
    await runOn("2027-01-31");
    as("owner");
    await at(at5("2027-02-01"), () => updateInvoiceSchedule(id, template({ lineItems: [line({ taxRateId: VAT_12, unitPrice: 150 })] })));
    await prismadb.invoice_TaxRates.update({ where: { id: VAT_12 }, data: { rate: 20 } });
    try {
      await runOn("2027-02-28");
    } finally {
      await prismadb.invoice_TaxRates.update({ where: { id: VAT_12 }, data: { rate: 12 } });
    }
    expect((await invoicesOf(id)).map(({ grandTotal }) => Number(grandTotal))).toEqual([112, 180]);
  });

  it("keeps a date that still waits for its invoice when something else is edited", async () => {
    const id = await schedule();
    as("owner");
    await at(at5("2027-02-05"), () => updateInvoiceSchedule(id, template({ publicNotes: "New" })));
    await runOn("2027-02-05");
    expect(await datesOf(id)).toEqual(["2027-01-31"]);
  });

  it("the dates can change until the first invoice exists, not after it", async () => {
    const id = await schedule();
    as("owner");
    const change = (day: string, data: object) => at(at5(day), () => updateInvoiceSchedule(id, template(data)));
    expect(await change("2027-01-10", { frequency: "WEEKLY", startDate: "2027-01-05" })).toEqual({ id });
    expect((await read(id)).next).toBe("2027-01-12");
    await runOn("2027-01-12");

    expect(await change("2027-01-13", { frequency: "WEEKLY", startDate: "2027-01-06" })).toEqual({ error: "DATES_FIXED" });
    expect(await change("2027-01-13", { frequency: "MONTHLY", startDate: "2027-01-05" })).toEqual({ error: "DATES_FIXED" });
    expect((await read(id)).next).toBe("2027-01-19");
  });

  it("an earlier end date ends it; a later one lets it go on from today", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    as("owner");
    const endOn = (day: string, endDate: string | null) => at(at5(day), () => updateInvoiceSchedule(id, template({ endDate })));
    await endOn("2027-01-31", "2027-02-15");
    expect((await read(id)).next).toBeNull();
    await endOn("2027-01-31", "2027-12-31"); // the same day: 31 January has its invoice
    expect((await read(id)).next).toBe("2027-02-28");
    await endOn("2027-02-01", "2027-02-15");
    await endOn("2027-05-10", null);
    expect((await read(id)).next).toBe("2027-05-31");
  });

  it("deleting stops it and keeps its invoices", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    as("owner");
    await deleteInvoiceSchedule(id);
    await runOn("2027-02-28");
    expect(await datesOf(id)).toEqual(["2027-01-31"]);
    expect(await getScheduleById(id)).toBeNull();
    expect(await getScheduleFrequency(id)).toBeNull();
    expect((await getSchedules()).map((s) => s.id)).not.toContain(id);
    await expect(setInvoiceSchedulePaused(id, true)).rejects.toThrow("Forbidden");
  });

  it("a tax rate cannot be deleted while a schedule uses it", async () => {
    const { id: rateId } = await prismadb.invoice_TaxRates.create({ data: { name: tag, rate: 5, active: false } });
    const id = await schedule({ lineItems: [line({ taxRateId: rateId })] });
    const remove = async () => {
      as("admin");
      const request = new NextRequest(`http://localhost/api/admin/invoices/tax-rates/${rateId}`, { method: "DELETE" });
      const response = await DELETE(request, { params: Promise.resolve({ id: rateId }) });
      return [response.status, await response.json()];
    };
    expect(await remove()).toEqual([409, { error: "taxRateInUse" }]);
    as("owner");
    await deleteInvoiceSchedule(id);
    expect(await remove()).toEqual([200, { success: true }]);
  });
});

describe("access", () => {
  const changes: [string, (id: string) => Promise<unknown>][] = [
    ["edit", (id) => updateInvoiceSchedule(id, template({ publicNotes: "Mine" }))],
    ["skip missed dates", (id) => updateInvoiceSchedule(id, template({ publicNotes: "Mine", skipMissed: true, formDay: "2027-01-02" }))],
    ["pause", (id) => setInvoiceSchedulePaused(id, true)],
    ["delete", (id) => deleteInvoiceSchedule(id)],
  ];
  const row = (id: string) => prismadb.invoice_Schedules.findUniqueOrThrow({ where: { id }, include: { lineItems: true } });

  it.each(changes)("%s: only the owner, managers and admins", async (_, change) => {
    const id = await schedule();
    const before = await row(id);
    for (const [who, message] of [["other", "Forbidden"], ["partner", "Unauthorized"], [null, "Unauthorized"]] as const) {
      as(who);
      await expect(at(at5("2027-01-02"), () => change(id))).rejects.toThrow(message);
    }
    expect(await row(id)).toEqual(before);
    for (const who of ["owner", "boss", "admin"] as const) {
      const own = await schedule();
      as(who);
      await at(at5("2027-01-02"), () => change(own));
      expect(await row(own)).not.toEqual(before);
      expect((await row(own)).updatedAt).toEqual(new Date(at5("2027-01-02")));
    }
  });

  it("another user with access to the account still cannot reach the schedule, as with invoices", async () => {
    const id = await schedule();
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { assigned_to: USERS.other } });
    as("other");
    await expect(updateInvoiceSchedule(id, template())).rejects.toThrow("Forbidden");
    expect(await getScheduleById(id)).toBeNull();
  });

  it("creating needs write access to the account", async () => {
    for (const [who, message] of [["other", "Forbidden"], ["partner", "Unauthorized"], [null, "Unauthorized"]] as const) {
      as(who);
      await expect(createInvoiceSchedule({ ...template(), accountId })).rejects.toThrow(message);
    }
    expect(await prismadb.invoice_Schedules.count({ where: { accountId } })).toBe(0);
  });

  it("takes only the fields of the form", async () => {
    const foreign = await account({ assigned_to: USERS.other, createdBy: USERS.other });
    const extra = { id: randomUUID(), createdBy: USERS.other, nextRunDate: "2020-01-01", paused: true, deletedAt: "2020-01-01", lastProblem: "x" };
    const id = await schedule(extra);
    expect(id).not.toBe(extra.id);
    expect(await row(id)).toMatchObject({ createdBy: USERS.owner, paused: false, deletedAt: null, lastProblem: null, nextRunDate: new Date("2027-01-31") });
    await at(at5("2027-01-02"), () => updateInvoiceSchedule(id, { ...template(), ...extra, accountId: foreign }));
    expect(await row(id)).toMatchObject({ accountId, createdBy: USERS.owner, paused: false, deletedAt: null, lastProblem: null, nextRunDate: new Date("2027-01-31") });
  });

  it("shows a schedule to its owner, managers and admins, like their invoices", async () => {
    const id = await schedule();
    await runOn("2027-01-31");
    for (const [who, visible] of [["owner", true], ["boss", true], ["admin", true], ["other", false]] as const) {
      as(who);
      expect((await getSchedules()).some((s) => s.id === id)).toBe(visible);
      expect((await getScheduleById(id))?.invoices.length ?? null).toBe(visible ? 1 : null);
      expect(await getScheduleFrequency(id)).toBe(visible ? "MONTHLY" : null);
    }
    for (const who of ["partner", null] as const) {
      as(who);
      await expect(getSchedules()).rejects.toThrow();
      await expect(getScheduleById(id)).rejects.toThrow();
      await expect(getScheduleFrequency(id)).rejects.toThrow();
    }
  });

  it("a manager who saves the schedule of someone without access takes it over; otherwise the owner stays", async () => {
    const id = await schedule();
    as("boss");
    await at(at5("2027-01-02"), () => updateInvoiceSchedule(id, template()));
    expect((await read(id)).createdBy).toBe(USERS.owner);

    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { assigned_to: USERS.other, createdBy: USERS.other } });
    as("owner");
    await expect(updateInvoiceSchedule(id, template())).rejects.toThrow("Forbidden");
    as("boss");
    await at(at5("2027-01-03"), () => updateInvoiceSchedule(id, template()));
    expect((await read(id)).createdBy).toBe(USERS.boss);
    await runOn("2027-01-31");
    expect((await invoicesOf(id)).map(({ createdBy }) => createdBy)).toEqual([USERS.boss]);
  });
});
