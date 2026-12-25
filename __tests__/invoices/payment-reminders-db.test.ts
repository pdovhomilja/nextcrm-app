/**
 * Payment reminder job on a real Postgres, with only Resend, the storage and Inngest replaced.
 * DB-backed: CI runs it in the integration job.
 *
 * Invoices are due on Monday 26 February 2024. In that leap year 3, 7 and 14 days later are
 * 29 February, 4 March and 11 March.
 */
const send = jest.fn();
jest.mock("@/lib/resend", () => ({ __esModule: true, default: async () => ({ emails: { send } }) }));
jest.mock("@/lib/invoices/storage", () => ({ getInvoicePdfStream: jest.fn(async () => [new Uint8Array([1])]) }));
jest.mock("@react-email/render", () => ({
  render: async (email: React.ReactElement) => jest.requireActual("react-dom/server").renderToStaticMarkup(email),
}));
// The invoice email itself loads its translations asynchronously, which the render above cannot do
jest.mock("@/emails/InvoiceEmail", () => ({ InvoiceEmail: () => null }));
jest.mock("@/inngest/client", () => ({ inngest: { createFunction: (_config: unknown, handler: unknown) => handler } }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn() }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));

import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import * as React from "react";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";
import { getUser } from "@/actions/get-user";
import { addPayment } from "@/actions/invoices/add-payment";
import { setRemindersPaused } from "@/actions/invoices/set-reminders-paused";
import { sendInvoiceEmail } from "@/actions/invoices/send-invoice-email";
import { claimReminder } from "@/lib/invoices/reminders";
import { markOverdueInvoices } from "@/lib/invoices/mark-overdue";
import { getInvoicePdfStream } from "@/lib/invoices/storage";
import { invoicesPaymentReminders } from "@/inngest/functions/invoices/payment-reminders";

(global as { React?: typeof React }).React = React;

const DAY_3 = "2024-02-29";
const DAY_4 = "2024-03-01";
const DAY_7 = "2024-03-04";
const DAY_14 = "2024-03-11";

const userId = randomUUID();
const accountId = randomUUID();
const accounts: string[] = [accountId];
let schedule: number[];

type Run = (args: { step: { run: (name: string, fn: () => unknown) => unknown } }) => Promise<{ due: number; sent: number; noEmail: number }>;

/** Tries of a step, as Inngest's default of 4 retries gives. */
const STEP_TRIES = 5;

/**
 * Runs the job at 13:00 UTC of a day. `before` runs right before the step of that name. A step that throws is tried
 * again, and once it is out of tries the job gets the error, as with Inngest.
 */
async function runOn(day: string, before: Record<string, () => Promise<unknown>> = {}) {
  jest.useFakeTimers({
    now: new Date(`${day}T13:00:00Z`),
    doNotFake: ["hrtime", "nextTick", "performance", "queueMicrotask", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
  });
  try {
    return await (invoicesPaymentReminders as unknown as Run)({
      step: {
        run: async (name, fn) => {
          await before[name]?.();
          for (let tried = 1; ; tried++) {
            try {
              return JSON.parse(JSON.stringify((await fn()) ?? null)); // as Inngest hands it over
            } catch (err) {
              if (tried === STEP_TRIES) throw err;
            }
          }
        },
      },
    });
  } finally {
    jest.useRealTimers();
  }
}

type Data = Parameters<typeof prismadb.invoices.create>[0]["data"];
async function invoice(data: Partial<Data> = {}): Promise<string> {
  const { id } = await prismadb.invoices.create({
    data: {
      status: "OVERDUE", number: `INV-${randomUUID().slice(0, 8)}`, accountId, createdBy: userId, currency: "USD",
      dueDate: new Date("2024-02-26T00:00:00Z"), grandTotal: 100, balanceDue: 100, pdfStorageKey: "invoice.pdf",
      ...data,
    } as never,
  });
  return id;
}

async function account(data: { email?: string | null; deletedAt?: Date } = {}) {
  const { id } = await prismadb.crm_Accounts.create({ data: { v: 0, name: "Customer", email: "customer@x.example", ...data } });
  accounts.push(id);
  return id;
}

const read = (id: string) =>
  prismadb.invoices.findUniqueOrThrow({
    where: { id },
    select: {
      reminderCount: true, lastReminderAt: true, lastReminderDay: true,
      activity: { where: { action: { startsWith: "REMINDER" } }, select: { action: true, actorId: true, meta: true }, orderBy: { createdAt: "asc" } },
    },
  });

const NOTHING_SENT = { reminderCount: 0, lastReminderAt: null, lastReminderDay: null, activity: [] };

beforeAll(async () => {
  await prismadb.currency.upsert({ where: { code: "USD" }, update: {}, create: { code: "USD", name: "US Dollar", symbol: "$" } });
  await prismadb.currency.upsert({ where: { code: "EUR" }, update: {}, create: { code: "EUR", name: "Euro", symbol: "€" } });
  await prismadb.users.create({ data: { id: userId, email: `${userId}@reminders.test`, role: "user" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: "Customer", email: "customer@x.example" } });
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  send.mockReset(); // drops answers a failed test left queued
  send.mockResolvedValue({ data: { id: "mail" }, error: null });
  jest.mocked(getUser).mockResolvedValue({ id: userId, role: "user" } as never);
  schedule = [3, 7, 14];
  // One row for the whole app, and other suites share this database
  jest.spyOn(prismadb.invoice_Settings, "findFirst").mockImplementation((async () => ({
    reminderDays: schedule, companyName: "Seller Ltd", companyEmail: "billing@seller.example",
  })) as never);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await deleteInvoices({ accountId: { in: accounts }, originalInvoiceId: { not: null } });
  await deleteInvoices({ accountId: { in: accounts } });
});

afterAll(async () => {
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: accounts } } });
  await prismadb.users.delete({ where: { id: userId } });
  await prismadb.$disconnect();
});

describe("schedule", () => {
  it.each(["2024-02-26T00:00:00Z", "2024-02-26T23:30:00Z"])("sends each reminder once, on its day (due %s)", async (due) => {
    const id = await invoice({ dueDate: new Date(due) });
    const sentOn: string[] = [];
    for (let day = new Date("2024-02-26T00:00:00Z"); day < new Date("2024-04-30"); day.setUTCDate(day.getUTCDate() + 1)) {
      const date = day.toISOString().slice(0, 10);
      const { sent } = await runOn(date);
      if (sent) sentOn.push(date);
      expect((await runOn(date)).sent).toBe(0); // again on the same day
    }
    expect(sentOn).toEqual([DAY_3, DAY_7, DAY_14]);
    expect(send).toHaveBeenCalledTimes(3);
    expect(await read(id)).toEqual({
      reminderCount: 3,
      lastReminderAt: expect.any(Date),
      lastReminderDay: 14,
      activity: [3, 7, 14].map((day) => ({
        action: "REMINDER_SENT", actorId: null, meta: { day, to: "customer@x.example", balance: "100" },
      })),
    });
    expect((await read(id)).lastReminderAt!.toISOString().slice(0, 10)).toBe(DAY_14);
  });

  it("sends nothing while no days are set", async () => {
    schedule = [];
    const id = await invoice();
    expect(await runOn(DAY_3)).toEqual({ due: 0, sent: 0, noEmail: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(await read(id)).toEqual(NOTHING_SENT);
  });

  it("sends one reminder, not a burst, after the job missed days", async () => {
    const id = await invoice();
    await runOn("2024-03-05"); // 8 days late: those for day 3 and day 7 are due
    expect(send).toHaveBeenCalledTimes(1);
    expect(await read(id)).toMatchObject({ reminderCount: 1, lastReminderDay: 7 });
  });

  it("leaves old debts alone when reminders are switched on", async () => {
    const id = await invoice();
    expect((await runOn("2024-03-18")).due).toBe(0); // 21 days late, a week after the last day
    expect(await read(id)).toEqual(NOTHING_SENT);
    expect((await runOn("2024-03-17")).sent).toBe(1); // 20 days late
  });
});

describe("the email", () => {
  it("asks for the remaining balance, with the PDF and the company's address for replies", async () => {
    const id = await invoice({ number: "INV-1", grandTotal: 1234.5, paidTotal: 234, balanceDue: 1000.5 });
    await runOn(DAY_3);
    const [mail, options] = send.mock.calls[0];
    expect(mail).toMatchObject({
      to: "customer@x.example",
      replyTo: "billing@seller.example",
      subject: "Payment reminder: invoice INV-1",
      attachments: [{ filename: "invoice-INV-1.pdf", content: Buffer.from([1]) }],
    });
    expect(mail.html).toContain("invoice INV-1, due on 2024-02-26, has not been paid in full. The remaining balance is 1000.50 USD.");
    expect(mail.html).not.toContain("1234.50");
    expect(mail.html).toContain("Seller Ltd");
    expect(options.idempotencyKey).toBe(`invoice-reminder/${id}/3`);
  });

  it("is in the language of the invoice PDF", async () => {
    await invoice({ number: "INV-2", pdfLanguage: "cz", balanceDue: 1000.5 });
    await runOn(DAY_3);
    expect(send.mock.calls[0][0].subject).toBe("Upomínka: faktura INV-2");
    expect(send.mock.calls[0][0].html.replace(/ /g, " ")).toContain("splatností 26. 2. 2024 plně uhrazena. Zbývá uhradit 1 000,50 USD.");
  });
});

describe("payments", () => {
  const pay = (invoiceId: string, amount: number) => addPayment({ invoiceId, amount, paidAt: new Date(), method: "Cash" });

  it("stops after a full payment", async () => {
    const id = await invoice();
    await runOn(DAY_3);
    await pay(id, 100);
    await markOverdueInvoices(new Date(`${DAY_7}T12:00:00Z`));
    await runOn(DAY_7);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("asks for the rest after a part payment", async () => {
    const id = await invoice();
    await runOn(DAY_3);
    await pay(id, 30);
    await markOverdueInvoices(new Date(`${DAY_7}T12:00:00Z`));
    await runOn(DAY_7);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].html).toContain("100.00 USD");
    expect(send.mock.calls[1][0].html).toContain("70.00 USD");
  });

  // A part payment sets the invoice to PARTIALLY_PAID until the next noon run marks it overdue again
  it("keeps the count when a part payment takes the invoice out of OVERDUE and back", async () => {
    const id = await invoice();
    await runOn(DAY_3);
    await pay(id, 30);
    await runOn(DAY_4);
    await markOverdueInvoices(new Date(`${DAY_4}T12:00:00Z`));
    await runOn(DAY_4);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await read(id)).toMatchObject({ reminderCount: 1, lastReminderDay: 3 });
  });

  it("sends nothing when the customer pays while the job runs", async () => {
    const id = await invoice();
    const { due, sent } = await runOn(DAY_3, { [`send-${id}`]: () => pay(id, 100) });
    expect([due, sent]).toEqual([1, 0]);
    expect(send).not.toHaveBeenCalled();
    expect(await read(id)).toEqual(NOTHING_SENT);
  });
});

describe("credit notes", () => {
  const pay = (invoiceId: string, amount: number) => addPayment({ invoiceId, amount, paidAt: new Date(), method: "Cash" });
  const credit = (originalInvoiceId: string, grandTotal: number, data: object = {}) =>
    invoice({ type: "CREDIT_NOTE", status: "ISSUED", originalInvoiceId, grandTotal, balanceDue: grandTotal, ...data });
  const html = () => send.mock.calls[0][0].html.replace(/\u00a0/g, " ");

  it("lower what the reminder asks for, and the email names them", async () => {
    const id = await invoice({ grandTotal: 100.3, balanceDue: 100.3 });
    await credit(id, 30.1, { number: "CN-1" });
    expect(await runOn(DAY_3)).toEqual({ due: 1, sent: 1, noEmail: 0 });
    expect(html()).toContain("The remaining balance is 70.20 USD.");
    expect(html()).toContain("This amount is already reduced by credit note CN-1; the attached invoice shows the original total.");
    expect((await read(id)).activity).toMatchObject([{ meta: { balance: "70.2" } }]);
  });

  it("are all named, also in Czech", async () => {
    const id = await invoice({ pdfLanguage: "cz", balanceDue: 1500 });
    await credit(id, 200, { number: "CN-2" });
    await credit(id, 100, { number: "CN-1" });
    await runOn(DAY_3);
    expect(html()).toContain("Zbývá uhradit 1 200,00 USD.");
    expect(html()).toContain("Částka je už snížena o dobropisy CN-1, CN-2; přiložená faktura uvádí původní celkovou částku.");
  });

  it("are not mentioned when there are none", async () => {
    await invoice();
    await runOn(DAY_3);
    expect(html()).not.toContain("credit note");
  });

  it.each([
    ["one over the whole amount", [100]],
    ["one over more than the whole amount", [120]],
    ["two that add up to the whole amount", [33.3, 66.7]],
  ])("stop the reminders: %s", async (_, amounts) => {
    const id = await invoice();
    for (const amount of amounts) await credit(id, amount);
    expect((await runOn(DAY_3)).due).toBe(0);
  });

  it("count together with a part payment", async () => {
    const id = await invoice();
    await credit(id, 30);
    await pay(id, 20);
    await markOverdueInvoices(new Date(`${DAY_3}T12:00:00Z`));
    await runOn(DAY_3);
    expect(html()).toContain("The remaining balance is 50.00 USD.");

    await pay(id, 50);
    await markOverdueInvoices(new Date(`${DAY_7}T12:00:00Z`));
    expect((await runOn(DAY_7)).due).toBe(0);
  });

  it("count in full when they were paid out or set off", async () => {
    const id = await invoice();
    await credit(id, 40, { status: "PAID", paidTotal: 40, balanceDue: 0 });
    await runOn(DAY_3);
    expect(html()).toContain("60.00 USD");
  });

  it.each(["DRAFT", "CANCELLED"] as const)("do not count while in status %s", async (status) => {
    const id = await invoice();
    await credit(id, 100, { status });
    await runOn(DAY_3);
    expect(html()).toContain("100.00 USD");
    expect(html()).not.toContain("credit note");
  });

  it("stop the reminders in another currency, whatever the amount", async () => {
    const id = await invoice();
    await credit(id, 10);
    await credit(id, 1, { currency: "EUR" });
    expect((await runOn(DAY_3)).due).toBe(0);
  });

  it("count when they are issued while the job runs", async () => {
    const id = await invoice();
    await runOn(DAY_3, { [`send-${id}`]: () => credit(id, 25) });
    expect(html()).toContain("75.00 USD");

    send.mockClear();
    const other = await invoice();
    expect(await runOn(DAY_3, { [`send-${other}`]: () => credit(other, 100) })).toMatchObject({ due: 1, sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(await read(other)).toEqual(NOTHING_SENT);
  });

  it("over the whole amount leave nobody to look an email up for", async () => {
    const id = await invoice({ accountId: await account({ email: null }) });
    await credit(id, 100);
    expect(await runOn(DAY_3)).toEqual({ due: 0, sent: 0, noEmail: 0 });
  });
});

describe("skipped invoices", () => {
  it.each(["DRAFT", "ISSUED", "SENT", "PARTIALLY_PAID", "PAID", "CANCELLED", "DISPUTED", "REFUNDED", "WRITTEN_OFF"])("%s", async (status) => {
    await invoice({ status: status as never });
    expect((await runOn(DAY_3)).due).toBe(0);
  });

  it.each<[string, Partial<Data>]>([
    ["a credit note", { type: "CREDIT_NOTE" }],
    ["a proforma", { type: "PROFORMA" }],
    ["nothing left to pay", { balanceDue: 0 }],
    ["reminders paused", { remindersPaused: true }],
    ["no PDF", { pdfStorageKey: null }],
    ["no due date", { dueDate: null }],
  ])("%s", async (_, data) => {
    await invoice(data);
    expect((await runOn(DAY_3)).due).toBe(0);
  });

  it("one of an archived account", async () => {
    await invoice({ accountId: await account({ deletedAt: new Date() }) });
    expect((await runOn(DAY_3)).due).toBe(0);
  });

  it("one that is deleted while the job runs", async () => {
    const id = await invoice();
    const remove = () => deleteInvoices({ id });
    expect((await runOn(DAY_3, { [`claim-${id}`]: remove })).sent).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([null, "", " "])("one whose customer has no email (%j), until there is one", async (email) => {
    const customer = await account({ email });
    const id = await invoice({ accountId: customer });
    expect(await runOn(DAY_3)).toEqual({ due: 0, sent: 0, noEmail: 1 });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(id));
    expect(await read(id)).toEqual(NOTHING_SENT);

    await prismadb.crm_Accounts.update({ where: { id: customer }, data: { email: "new@x.example" } });
    expect((await runOn(DAY_4)).sent).toBe(1);
  });
});

describe("the address", () => {
  /** An entry of the invoice's activity, `minutes` after the due date. */
  const logged = (invoiceId: string, action: string, meta: unknown, minutes: number) =>
    prismadb.invoice_Activity.create({
      data: { invoiceId, action, meta: meta === null ? Prisma.DbNull : (meta as never), createdAt: new Date(Date.UTC(2024, 1, 26, 0, minutes)) },
    });
  const recipients = () => send.mock.calls.map(([mail]) => mail.to);

  it("is the one the invoice was emailed to, not the account's", async () => {
    const id = await invoice({ status: "ISSUED" });
    expect(await sendInvoiceEmail({ invoiceId: id, to: "ap@buyer.example" })).toEqual({ success: true });
    await prismadb.invoices.update({ where: { id }, data: { status: "OVERDUE" } });
    send.mockClear();

    expect(await runOn(DAY_3)).toEqual({ due: 1, sent: 1, noEmail: 0 });
    expect(recipients()).toEqual(["ap@buyer.example"]);
    expect((await read(id)).activity).toEqual([
      { action: "REMINDER_SENT", actorId: null, meta: { day: 3, to: "ap@buyer.example", balance: "100" } },
    ]);
  });

  it("is that of the latest email of the invoice", async () => {
    const id = await invoice();
    await logged(id, "EMAIL_SENT", { to: "second@buyer.example" }, 20); // written first, sent later
    await logged(id, "SENT", { to: "first@buyer.example" }, 10);
    await runOn(DAY_3);
    expect(recipients()).toEqual(["second@buyer.example"]);
  });

  it("reminds an invoice whose account has no email, when the invoice was emailed", async () => {
    const id = await invoice({ accountId: await account({ email: null }) });
    await logged(id, "SENT", { to: "ap@buyer.example" }, 10);
    expect(await runOn(DAY_3)).toEqual({ due: 1, sent: 1, noEmail: 0 });
    expect(recipients()).toEqual(["ap@buyer.example"]);
    expect((await read(id)).reminderCount).toBe(1);
  });

  it("is read again right before the send", async () => {
    const id = await invoice();
    const emailAgain = () => logged(id, "EMAIL_SENT", { to: "new@buyer.example" }, 30);
    await runOn(DAY_3, { [`send-${id}`]: emailAgain });
    expect(recipients()).toEqual(["new@buyer.example"]);
    expect((await read(id)).activity[0].meta).toMatchObject({ to: "new@buyer.example" });
  });

  it("is the account's for an invoice never emailed from the app", async () => {
    const id = await invoice();
    await logged(await invoice(), "SENT", { to: "other@buyer.example" }, 10); // another invoice of the account
    await logged(id, "REMINDER_SENT", { day: 1, to: "stale@buyer.example", balance: "100" }, 20);
    await logged(id, "ISSUED", { to: "stale@buyer.example" }, 30);
    await runOn(DAY_3);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.find(([, options]) => options.idempotencyKey === `invoice-reminder/${id}/3`)![0].to)
      .toBe("customer@x.example");
  });

  it.each([null, {}, { to: "" }, { to: " " }, { to: 5 }, ["ap@buyer.example"]])(
    "is the account's when the latest email has no usable address (%j)",
    async (meta) => {
      const id = await invoice();
      await logged(id, "SENT", meta, 10);
      await runOn(DAY_3);
      expect(recipients()).toEqual(["customer@x.example"]);
    },
  );
});

describe("failed and overlapping runs", () => {
  it("does not count a refused email as sent, tries again the next day, and mails the others", async () => {
    const refused = await invoice({ dueDate: new Date("2024-02-25T00:00:00Z") }); // the first one in the run
    const other = await invoice();
    send.mockResolvedValueOnce({ data: null, error: { name: "validation_error", statusCode: 422, message: "raw text" } });
    expect(await runOn(DAY_3)).toEqual({ due: 2, sent: 1, noEmail: 0 });
    expect(await read(refused)).toEqual(NOTHING_SENT);
    expect((await read(other)).reminderCount).toBe(1);

    expect((await runOn(DAY_4)).sent).toBe(1);
    expect(await read(refused)).toMatchObject({ reminderCount: 1, lastReminderDay: 3 });
  });

  it("keeps the day of the reminder before when the next one fails", async () => {
    const id = await invoice();
    await runOn(DAY_3);
    send.mockResolvedValueOnce({ data: null, error: { name: "validation_error", statusCode: 422, message: "raw text" } });
    await runOn(DAY_7);
    expect(await read(id)).toMatchObject({ reminderCount: 1, lastReminderDay: 3 });
  });

  // Hand-made answers of Resend. deliver tries once more by itself after no answer, so a timeout takes two calls.
  const TIMEOUT = { data: null, error: { name: "application_error", statusCode: null, message: "Unable to fetch data" } };
  const SERVER_ERROR = { data: null, error: { name: "internal_server_error", statusCode: 500, message: "raw text" } };
  const REFUSED = { data: null, error: { name: "validation_error", statusCode: 422, message: "raw text" } };
  const keys = () => send.mock.calls.map(([, options]) => options.idempotencyKey);

  it.each([
    ["a timeout", [TIMEOUT, TIMEOUT]],
    ["a 5xx", [SERVER_ERROR]],
  ])("tries again within the run after %s, under the same key, and counts the reminder once", async (_, failures) => {
    const id = await invoice();
    for (const failure of failures) send.mockResolvedValueOnce(failure);
    expect(await runOn(DAY_3)).toEqual({ due: 1, sent: 1, noEmail: 0 });
    expect(send).toHaveBeenCalledTimes(failures.length + 1);
    expect(new Set(keys())).toEqual(new Set([`invoice-reminder/${id}/3`]));
    expect(await read(id)).toMatchObject({ reminderCount: 1, lastReminderDay: 3 });
    expect((await read(id)).activity).toHaveLength(1);

    expect((await runOn(DAY_4)).sent).toBe(0); // and not again the next day
    expect(send).toHaveBeenCalledTimes(failures.length + 1);
  });

  it("does not try a refused email again within the run", async () => {
    const id = await invoice();
    send.mockResolvedValueOnce(REFUSED);
    expect((await runOn(DAY_3)).sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await read(id)).toEqual(NOTHING_SENT);
  });

  it("keeps a reminder Resend never answered for as taken, sends it no more and still mails the others", async () => {
    const unanswered = await invoice({ dueDate: new Date("2024-02-25T00:00:00Z") }); // the first one in the run
    const other = await invoice();
    for (let i = 0; i < 2 * STEP_TRIES; i++) send.mockResolvedValueOnce(TIMEOUT);
    expect(await runOn(DAY_3)).toEqual({ due: 2, sent: 1, noEmail: 0 });
    expect(send).toHaveBeenCalledTimes(2 * STEP_TRIES + 1);
    expect(await read(unanswered)).toEqual({ ...NOTHING_SENT, lastReminderDay: 3 });
    expect((await read(other)).reminderCount).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      `[INVOICE_REMINDER] reminder of invoice ${unanswered} not confirmed, not sent again: reminder not confirmed by Resend: application_error`,
    );

    expect((await runOn(DAY_4)).sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(2 * STEP_TRIES + 1);
    expect((await runOn(DAY_7)).sent).toBe(2); // the next reminder goes as planned
  });

  it("does not send without the PDF when the storage fails", async () => {
    const id = await invoice();
    jest.mocked(getInvoicePdfStream).mockRejectedValueOnce(new Error("storage down"));
    expect((await runOn(DAY_3)).sent).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(await read(id)).toEqual(NOTHING_SENT);
  });

  it("sends one email when two runs overlap", async () => {
    const id = await invoice();
    // The second run starts when the first has found the invoice, and takes it first
    const { due, sent } = await runOn(DAY_3, { [`claim-${id}`]: () => runOn(DAY_3) });
    expect([due, sent]).toEqual([1, 0]);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await read(id)).reminderCount).toBe(1);
  });

  it("gives a reminder to one of two runs that take it at the same moment", async () => {
    const reminder = { invoiceId: await invoice(), day: 3, lastDay: null };
    let second!: Promise<boolean>;
    await prismadb.$transaction(async (tx) => {
      await tx.invoices.update({ where: { id: reminder.invoiceId }, data: { lastReminderDay: 3 } });
      const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      second = claimReminder(reminder);
      // Commit only once the second one waits for the row
      for (let waiting = false; !waiting; ) {
        [{ waiting }] = await prismadb.$queryRaw<{ waiting: boolean }[]>`
          SELECT count(*) > 0 AS waiting FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
      }
    }, { timeout: 20_000 });
    expect(await second).toBe(false);
  });
});

describe("setRemindersPaused", () => {
  it("stops the reminders of one invoice until they are resumed, and records who did it", async () => {
    const id = await invoice();
    await setRemindersPaused(id, true);
    await setRemindersPaused(id, true);
    expect((await runOn(DAY_3)).due).toBe(0);
    await setRemindersPaused(id, false);
    expect((await runOn(DAY_4)).sent).toBe(1);
    const changes = (await read(id)).activity.filter((a) => a.action !== "REMINDER_SENT");
    expect(changes.map((a) => [a.action, a.actorId])).toEqual([["REMINDERS_PAUSED", userId], ["REMINDERS_RESUMED", userId]]);
  });

  it.each([
    ["another user", "user", randomUUID(), "OVERDUE"],
    ["a partner", "partner", userId, "OVERDUE"],
    ["the owner, once it is paid", "user", userId, "PAID"],
  ])("refuses %s", async (_, role, caller, status) => {
    const id = await invoice({ status: status as never });
    jest.mocked(getUser).mockResolvedValue({ id: caller, role } as never);
    await expect(setRemindersPaused(id, true)).rejects.toThrow("Cannot change the reminders of this invoice");
    expect((await read(id)).activity).toEqual([]);
  });
});
