/**
 * The status of an invoice with credit notes, on a real Postgres, with only the session, the exchange rate, the PDF
 * file and the storage replaced. DB-backed: CI runs it in the integration job.
 *
 * The example: an invoice of 1210.00, a credit note of 210.55 and a payment of 999.45.
 */
const session = { id: "", role: "admin" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => session) }));
jest.mock("@/lib/plugins/registry", () => ({ getRegistry: () => [], findPlugin: () => undefined }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: jest.fn(async () => 1) }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: jest.fn(async () => Buffer.from("pdf")) }));
jest.mock("@/lib/invoices/storage", () => ({ uploadInvoicePdf: jest.fn(async () => "invoices/test.pdf"), getInvoiceLogo: jest.fn() }));

import { randomUUID } from "node:crypto";
import { addPayment } from "@/actions/invoices/add-payment";
import { cancelInvoice } from "@/actions/invoices/cancel-invoice";
import { deletePayment } from "@/actions/invoices/delete-payment";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { getInvoiceAging, getInvoices } from "@/app/[locale]/(routes)/invoices/data/get-invoices";
import { markOverdueInvoices } from "@/lib/invoices/mark-overdue";
import { isOverdue } from "@/lib/invoices/overdue";
import { createDataApi } from "@/lib/plugins/data-api";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";

const TAG = `credit-note-status-${randomUUID()}`;
const CURRENCY = "ZQS";
const OTHER_CURRENCY = "ZQT";
// Set here: an undefined id in the cleanup would delete the rows of everyone
const accountId = randomUUID();
const userId = randomUUID();
const seriesIds = [randomUUID(), randomUUID()];
const YESTERDAY = new Date(Date.now() - 86_400_000);
const plugin = createDataApi(TAG, ["invoices:read", "payments:create"]);

beforeAll(async () => {
  session.id = userId;
  await prismadb.users.create({ data: { id: userId, email: `${TAG}@example.com`, role: "admin" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: TAG } });
  await prismadb.currency.createMany({ data: [CURRENCY, OTHER_CURRENCY].map((code) => ({ code, name: code, symbol: code })) });
  await prismadb.invoice_Series.createMany({
    data: seriesIds.map((id, i) => ({ id, name: `${TAG}-${i}`, prefixTemplate: `${TAG}/${i}/{####}` })),
  });
  // The suites beside this one share the only row of settings
  jest.spyOn(prismadb.invoice_Settings, "findFirst").mockResolvedValue({ baseCurrency: CURRENCY, defaultDueDays: 14 } as never);
});

afterAll(async () => {
  await prismadb.invoice_Payments.deleteMany({ where: { invoice: { accountId } } });
  await deleteInvoices({ accountId, originalInvoiceId: { not: null } });
  await deleteInvoices({ accountId });
  await prismadb.invoice_Series.deleteMany({ where: { id: { in: seriesIds } } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: userId } });
  await prismadb.currency.deleteMany({ where: { code: { in: [CURRENCY, OTHER_CURRENCY] } } });
  await prismadb.$disconnect();
});

let count = 0;
const newInvoice = async (data: object = {}) =>
  (await prismadb.invoices.create({
    data: {
      createdBy: userId, accountId, currency: CURRENCY, status: "ISSUED", number: `${TAG}-${++count}`,
      issueDate: new Date("2026-01-01T00:00:00Z"), dueDate: YESTERDAY, grandTotal: "1210.00", balanceDue: "1210.00", ...data,
    },
  })).id;

/** A draft, as the form saves it. */
const draftCredit = async (originalInvoiceId: string, amount: string, data: object = {}) =>
  newInvoice({
    type: "CREDIT_NOTE", status: "DRAFT", number: null, issueDate: null, originalInvoiceId, seriesId: seriesIds[0],
    grandTotal: amount, balanceDue: amount,
    lineItems: { create: { position: 0, description: "Credit", quantity: 1, unitPrice: amount, lineSubtotal: amount, lineVat: 0, lineTotal: amount } },
    ...data,
  });
const issue = async (id: string) => {
  const result = await issueInvoice({ invoiceId: id });
  if ("error" in result) throw new Error(result.error);
};
const credit = async (...args: Parameters<typeof draftCredit>) => issue(await draftCredit(...args));

const pay = (invoiceId: string, amount: number) => addPayment({ invoiceId, amount, paidAt: new Date(), method: "Cash" });
const payByPlugin = (invoiceId: string, amount: string) =>
  plugin.invoices.recordPayment({ invoiceId, externalId: randomUUID(), amount, currency: CURRENCY, paidAt: new Date(), method: "Card" });
const removePayment = async (invoiceId: string, amount: number) => {
  const { id } = await prismadb.invoice_Payments.findFirstOrThrow({ where: { invoiceId, amount, deletedAt: null } });
  expect(await deletePayment(id)).not.toHaveProperty("error");
};

async function stored(id: string) {
  const invoice = await prismadb.invoices.findUniqueOrThrow({ where: { id }, include: { activity: { orderBy: { createdAt: "asc" } } } });
  return {
    status: invoice.status, paid: invoice.paidTotal.toFixed(2), due: invoice.balanceDue.toFixed(2),
    logged: invoice.activity.map((a) => a.action),
  };
}
const statusOf = async (id: string) => (await stored(id)).status;

describe("an invoice that payments and credit notes cover together is paid", () => {
  it("when the payment comes last", async () => {
    const id = await newInvoice();
    await credit(id, "210.55");
    expect(await stored(id)).toEqual({ status: "ISSUED", paid: "0.00", due: "1210.00", logged: [] });
    await pay(id, 999.45);
    // The stored balance does not include credit notes: the exports and `amountOwed` build on it
    expect(await stored(id)).toEqual({ status: "PAID", paid: "999.45", due: "210.55", logged: ["PAYMENT_ADDED"] });
  });

  it("when the payment of a plugin comes last", async () => {
    const id = await newInvoice();
    await credit(id, "210.55");
    expect(await payByPlugin(id, "999.45")).toMatchObject({ status: "recorded", overpaid: "0.00" });
    expect(await stored(id)).toEqual({ status: "PAID", paid: "999.45", due: "210.55", logged: ["PAYMENT_ADDED"] });
  });

  it("when the credit note comes last, and its activity says who issued it", async () => {
    const id = await newInvoice();
    await pay(id, 999.45);
    expect(await statusOf(id)).toBe("PARTIALLY_PAID");
    await credit(id, "210.55");
    expect(await stored(id)).toEqual({ status: "PAID", paid: "999.45", due: "210.55", logged: ["PAYMENT_ADDED", "STATUS_CHANGED"] });
    expect(await prismadb.invoice_Activity.findFirst({ where: { invoiceId: id, action: "STATUS_CHANGED" } })).toMatchObject({
      actorId: userId, meta: { from: "PARTIALLY_PAID", to: "PAID" },
    });
  });

  it.each(["ISSUED", "SENT", "OVERDUE"])("when credit notes alone cover a %s one, without money received", async (status) => {
    const id = await newInvoice({ status });
    await credit(id, "1000.00");
    expect(await stored(id)).toMatchObject({ status, logged: [] });
    await credit(id, "210.00");
    expect(await stored(id)).toEqual({ status: "PAID", paid: "0.00", due: "1210.00", logged: ["STATUS_CHANGED"] });
  });

  it("but not when a cent is missing", async () => {
    const id = await newInvoice();
    await credit(id, "210.54");
    await pay(id, 999.45);
    expect(await statusOf(id)).toBe("PARTIALLY_PAID");
  });

  it("not by a draft or a cancelled credit note", async () => {
    const id = await newInvoice();
    const draft = await draftCredit(id, "210.55");
    await pay(id, 999.45);
    expect(await statusOf(id)).toBe("PARTIALLY_PAID");
    await cancelInvoice(draft);
    expect(await statusOf(id)).toBe("PARTIALLY_PAID");
  });

  it.each(["PAID", "CANCELLED", "DISPUTED", "REFUNDED", "WRITTEN_OFF"])("and one that is %s stays so, without an entry", async (status) => {
    const id = await newInvoice({ status });
    await credit(id, "1210.00");
    expect(await stored(id)).toMatchObject({ status, logged: [] });
  });
});

describe("a credit note in another currency", () => {
  it("changes nothing: only the payments count", async () => {
    const id = await newInvoice();
    await credit(id, "1210.00", { currency: OTHER_CURRENCY });
    await credit(id, "210.55");
    expect(await stored(id)).toMatchObject({ status: "ISSUED", logged: [] });
    await pay(id, 999.45);
    expect(await statusOf(id)).toBe("PARTIALLY_PAID");
    await markOverdueInvoices(new Date());
    expect(await statusOf(id)).toBe("OVERDUE");
    await pay(id, 210.55);
    expect(await statusOf(id)).toBe("PAID");
  });
});

it("a copy of a credit note, which older versions tied to that credit note, does not pay it", async () => {
  const note = await newInvoice({ type: "CREDIT_NOTE" });
  await credit(note, "1000.00");
  expect(await statusOf(note)).toBe("ISSUED");
  await pay(note, 210);
  expect(await statusOf(note)).toBe("PARTIALLY_PAID");
});

describe("deleting a payment of a covered invoice", () => {
  it("opens it again as Issued, and the daily job marks it overdue", async () => {
    const id = await newInvoice();
    await credit(id, "210.55");
    await pay(id, 999.45);
    await removePayment(id, 999.45);
    expect(await stored(id)).toMatchObject({ status: "ISSUED", paid: "0.00", due: "1210.00" });
    await markOverdueInvoices(new Date());
    expect(await statusOf(id)).toBe("OVERDUE");
  });

  it("opens it again as Sent when it was emailed, and as Partially Paid while another payment is left", async () => {
    const id = await newInvoice({ status: "SENT", activity: { create: { action: "SENT" } } });
    await credit(id, "210.55");
    await pay(id, 900);
    await pay(id, 99.45);
    expect(await statusOf(id)).toBe("PAID");
    await removePayment(id, 99.45);
    expect(await statusOf(id)).toBe("PARTIALLY_PAID");
    await removePayment(id, 900);
    expect(await statusOf(id)).toBe("SENT");
  });

  it.each([["210.55", 999.45], ["1210.00", 5]])("leaves it paid while the rest covers it (credited %s)", async (credited, first) => {
    const id = await newInvoice();
    await credit(id, credited);
    await payByPlugin(id, String(first));
    await payByPlugin(id, "7");
    await removePayment(id, 7);
    expect(await statusOf(id)).toBe("PAID");
    if (credited === "1210.00") {
      await removePayment(id, first);
      expect(await stored(id)).toMatchObject({ status: "PAID", paid: "0.00" });
    }
  });
});

describe("a covered invoice that an older version left open", () => {
  const leftOpen = (status: string) => newInvoice({ status, paidTotal: "999.45", balanceDue: "210.55" });
  const oldCredit = (originalInvoiceId: string, data: object = {}) =>
    newInvoice({ type: "CREDIT_NOTE", originalInvoiceId, grandTotal: "210.55", balanceDue: "210.55", ...data });

  it("is not marked overdue by the job and not highlighted in the list; one that still owes money is", async () => {
    const covered = await leftOpen("PARTIALLY_PAID");
    await oldCredit(covered);
    const open = await leftOpen("PARTIALLY_PAID");
    await oldCredit(open, { grandTotal: "210.54" });
    const unknown = await leftOpen("PARTIALLY_PAID");
    await oldCredit(unknown, { currency: OTHER_CURRENCY });

    const now = new Date();
    const red = async () => {
      // Read as the list page reads them, and shown in the browser
      const rows: Awaited<ReturnType<typeof getInvoices>> = JSON.parse(JSON.stringify(await getInvoices()));
      return Object.fromEntries(rows.map((row) => [row.id, isOverdue(row, now)]));
    };
    expect(await red()).toMatchObject({ [covered]: false, [open]: true, [unknown]: true });
    await markOverdueInvoices(now);
    expect(await stored(covered)).toMatchObject({ status: "PARTIALLY_PAID", logged: [] });
    expect([await statusOf(open), await statusOf(unknown)]).toEqual(["OVERDUE", "OVERDUE"]);
  });

  it("is left out of the receivables aging", async () => {
    await deleteInvoices({ accountId, originalInvoiceId: { not: null } });
    await prismadb.invoice_Payments.deleteMany({ where: { invoice: { accountId } } });
    await deleteInvoices({ accountId });
    await oldCredit(await leftOpen("OVERDUE"));
    await leftOpen("OVERDUE");
    const aging = await getInvoiceAging(new Date());
    expect(aging.find((row) => row.currency === CURRENCY)?.balances).toEqual([null, "210.55", null, null, null, null]);
  });
});

describe("at the same moment", () => {
  /** Until this many connections wait for the one with this pid, directly or behind each other */
  async function waitForWaiting(pid: number, waiters: number) {
    for (const end = Date.now() + 4000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 10))) {
      const [{ waiting }] = await prismadb.$queryRaw<{ waiting: number }[]>`
        WITH RECURSIVE behind(pid) AS (
          SELECT ${pid}::int
          UNION
          SELECT a.pid FROM pg_stat_activity a JOIN behind b ON b.pid = ANY(pg_blocking_pids(a.pid))
        ) SELECT count(*)::int - 1 AS waiting FROM behind`;
      if (waiting >= waiters) return;
    }
    throw new Error(`${waiters} actions should wait for the invoice`);
  }

  /** The actions start in this order, and all wait for the row of the invoice before one of them goes on */
  async function atOnce(invoiceId: string, ...actions: (() => Promise<unknown>)[]) {
    const running: Promise<unknown>[] = [];
    await prismadb.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Invoices" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
      const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      for (const action of actions) {
        running.push(action());
        await waitForWaiting(pid, running.length);
      }
    }, { timeout: 15_000 });
    await Promise.all(running);
  }

  it.each(["payment", "credit note"])("a payment and a credit note leave it paid (%s first)", async (first) => {
    const id = await newInvoice();
    const note = await draftCredit(id, "210.55");
    const actions = [() => pay(id, 999.45), () => issue(note)];
    await atOnce(id, ...(first === "payment" ? actions : actions.reverse()));
    expect(await stored(id)).toMatchObject({ status: "PAID", paid: "999.45" });
  });

  it.each(["payment", "credit note"])("a payment deleted as a credit note is issued leaves it open (%s first)", async (first) => {
    const id = await newInvoice();
    await pay(id, 999.45);
    const note = await draftCredit(id, "210.55");
    const actions = [() => removePayment(id, 999.45), () => issue(note)];
    await atOnce(id, ...(first === "payment" ? actions : actions.reverse()));
    expect(await stored(id)).toMatchObject({ status: "ISSUED", paid: "0.00" });
  });

  it("two credit notes from two series leave it paid", async () => {
    const id = await newInvoice();
    const notes = [await draftCredit(id, "1000.00"), await draftCredit(id, "210.00", { seriesId: seriesIds[1] })];
    await atOnce(id, () => issue(notes[0]), () => issue(notes[1]));
    expect(await stored(id)).toEqual({ status: "PAID", paid: "0.00", due: "1210.00", logged: ["STATUS_CHANGED"] });
  });

  it("the daily job and a credit note leave it paid", async () => {
    const id = await newInvoice();
    const note = await draftCredit(id, "1210.00");
    await atOnce(id, () => markOverdueInvoices(new Date()), () => issue(note));
    expect(await statusOf(id)).toBe("PAID");
  });

  it("ten rounds of two payments, two credit notes and the job without a held row leave it paid", async () => {
    for (let round = 0; round < 10; round++) {
      const id = await newInvoice();
      const notes = [await draftCredit(id, "200.00"), await draftCredit(id, "10.55", { seriesId: seriesIds[1] })];
      await Promise.all([pay(id, 900), issue(notes[0]), pay(id, 99.45), issue(notes[1]), markOverdueInvoices(new Date())]);
      expect(await stored(id)).toMatchObject({ status: "PAID", paid: "999.45", due: "210.55" });
    }
  }, 60_000);
});
