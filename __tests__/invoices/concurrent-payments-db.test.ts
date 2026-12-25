/**
 * Payments of one invoice that are added or deleted at the same moment, on a real Postgres, with only the session
 * replaced. DB-backed: CI runs it in the integration job.
 *
 * `atOnce` does not hope for a race: the test holds the invoice row until both actions wait for it.
 */
const session = { id: "" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => ({ ...session, role: "admin" })) }));

import { randomUUID } from "node:crypto";
import { addPayment } from "@/actions/invoices/add-payment";
import { deletePayment } from "@/actions/invoices/delete-payment";
import { prismadb } from "@/lib/prisma";

const TAG = `concurrent-payments-${randomUUID()}`;
// Set here: an undefined id in the cleanup would delete the rows of everyone
const accountId = randomUUID();
const userId = randomUUID();

beforeAll(async () => {
  session.id = userId;
  await prismadb.users.create({ data: { id: userId, email: `${TAG}@example.com`, role: "admin" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: TAG } });
  await prismadb.currency.createMany({ data: [{ code: "EUR", name: "Euro", symbol: "€" }], skipDuplicates: true });
});

afterAll(async () => {
  await prismadb.invoice_Payments.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoice_Activity.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: userId } });
  await prismadb.$disconnect();
});

/** An issued invoice of 1000 EUR with these payments already recorded; the totals as given, right or wrong */
async function invoiceWith(payments: number[] = [], paidTotal = payments.reduce((sum, amount) => sum + amount, 0)) {
  const { id } = await prismadb.invoices.create({
    data: {
      createdBy: userId, accountId, currency: "EUR", grandTotal: 1000, paidTotal, balanceDue: 1000 - paidTotal,
      status: paidTotal >= 1000 ? "PAID" : paidTotal > 0 ? "PARTIALLY_PAID" : "ISSUED",
    },
  });
  const paymentIds = payments.map(() => randomUUID());
  await prismadb.invoice_Payments.createMany({
    data: payments.map((amount, i) => ({ id: paymentIds[i], invoiceId: id, amount, paidAt: new Date(), createdBy: userId })),
  });
  return { id, paymentIds };
}

const pay = (invoiceId: string, amount: number) => addPayment({ invoiceId, amount, paidAt: new Date(), method: "Cash" });

/** What is stored: the payments, and what the invoice says about them */
async function stored(id: string) {
  const invoice = await prismadb.invoices.findUniqueOrThrow({ where: { id }, include: { payments: true, activity: true } });
  return {
    payments: invoice.payments.map((p) => Number(p.amount)).sort((a, b) => a - b),
    paid: Number(invoice.paidTotal),
    due: Number(invoice.balanceDue),
    status: invoice.status,
    logged: invoice.activity.length,
  };
}

/** Until this many connections wait for the one with this pid, directly or behind each other */
async function waitForWaiting(pid: number, count: number) {
  for (const end = Date.now() + 4000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 10))) {
    const [{ waiting }] = await prismadb.$queryRaw<{ waiting: number }[]>`
      WITH RECURSIVE behind(pid) AS (
        SELECT ${pid}::int
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN behind b ON b.pid = ANY(pg_blocking_pids(a.pid))
      ) SELECT count(*)::int - 1 AS waiting FROM behind`;
    if (waiting >= count) return;
  }
  throw new Error(`${count} actions should wait for the invoice`);
}

/** Runs something while the row of the invoice is held */
const whileHeld = (invoiceId: string, run: (pid: number) => Promise<unknown>) =>
  prismadb.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoices" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await run(pid);
  }, { timeout: 15_000 });

/** Both actions start before either is finished */
async function atOnce(invoiceId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const running: Promise<PromiseSettledResult<unknown>[]>[] = [];
  await whileHeld(invoiceId, async (pid) => {
    for (const action of [first, second]) {
      running.push(Promise.allSettled([action()]));
      await waitForWaiting(pid, running.length);
    }
  });
  return (await Promise.all(running)).flat();
}
const accepted = (results: PromiseSettledResult<unknown>[]) => results.filter((r) => r.status === "fulfilled").length;

describe("two payments on one invoice at the same moment", () => {
  it("both count", async () => {
    const { id } = await invoiceWith();
    expect(accepted(await atOnce(id, () => pay(id, 400), () => pay(id, 600)))).toBe(2);
    expect(await stored(id)).toEqual({ payments: [400, 600], paid: 1000, due: 0, status: "PAID", logged: 2 });
  });

  it("all count in ten rounds of three without a held row", async () => {
    for (let round = 0; round < 10; round++) {
      const { id } = await invoiceWith();
      await Promise.all([200, 300, 400].map((amount) => pay(id, amount)));
      expect(await stored(id)).toEqual({ payments: [200, 300, 400], paid: 900, due: 100, status: "PARTIALLY_PAID", logged: 3 });
    }
  }, 30_000);

  it.each([
    // The first leaves something open, so the second is taken, as it always was: more than the total is allowed
    [600, 2, { payments: [600, 600], paid: 1200, due: 0, status: "PAID", logged: 2 }],
    // The first pays everything, and a paid invoice takes no payment
    [1000, 1, { payments: [1000], paid: 1000, due: 0, status: "PAID", logged: 1 }],
  ])("of %d each end as they do one after the other", async (amount, taken, expected) => {
    const { id: inTurn } = await invoiceWith();
    const { id: together } = await invoiceWith();
    expect(accepted([...await Promise.allSettled([pay(inTurn, amount)]), ...await Promise.allSettled([pay(inTurn, amount)])])).toBe(taken);
    expect(accepted(await atOnce(together, () => pay(together, amount), () => pay(together, amount)))).toBe(taken);
    expect(await stored(inTurn)).toEqual(expected);
    expect(await stored(together)).toEqual(expected);
  });

  it("do not hold up another invoice", async () => {
    const { id: held } = await invoiceWith();
    const { id: other } = await invoiceWith();
    await whileHeld(held, () => pay(other, 1000));
    expect(await stored(other)).toMatchObject({ paid: 1000, due: 0, status: "PAID" });
  });
});

describe("a payment deleted at the same moment", () => {
  const AFTER = { payments: [500], paid: 500, due: 500, status: "PARTIALLY_PAID", logged: 2 };

  it("as another is added is taken off", async () => {
    const { id, paymentIds: [old] } = await invoiceWith([400]);
    expect(accepted(await atOnce(id, () => deletePayment(old), () => pay(id, 500)))).toBe(2);
    expect(await stored(id)).toEqual(AFTER);
  });

  it("as another is added is taken off, also when the new one comes first", async () => {
    const { id, paymentIds: [old] } = await invoiceWith([400]);
    expect(accepted(await atOnce(id, () => pay(id, 500), () => deletePayment(old)))).toBe(2);
    expect(await stored(id)).toEqual(AFTER);
  });

  it("as another is deleted: both are taken off", async () => {
    const { id, paymentIds: [a, b] } = await invoiceWith([300, 700]);
    expect(accepted(await atOnce(id, () => deletePayment(a), () => deletePayment(b)))).toBe(2);
    expect(await stored(id)).toEqual({ payments: [], paid: 0, due: 1000, status: "ISSUED", logged: 2 });
  });

  it("twice is taken off once", async () => {
    const { id, paymentIds: [a] } = await invoiceWith([300, 500]);
    expect(accepted(await atOnce(id, () => deletePayment(a), () => deletePayment(a)))).toBe(1);
    expect(await stored(id)).toEqual({ payments: [500], paid: 500, due: 500, status: "PARTIALLY_PAID", logged: 1 });
  });
});

describe("an invoice that lost a payment before", () => {
  it("is right again after the next payment", async () => {
    const { id } = await invoiceWith([200, 300], 300);
    await pay(id, 100);
    expect(await stored(id)).toMatchObject({ paid: 600, due: 400, status: "PARTIALLY_PAID" });
  });

  it("is right again after one is deleted", async () => {
    const { id, paymentIds: [a] } = await invoiceWith([200, 300], 200);
    await deletePayment(a);
    expect(await stored(id)).toMatchObject({ paid: 300, due: 700, status: "PARTIALLY_PAID" });
  });
});

it("keeps an invoice that has payments or activity", async () => {
  const { id, paymentIds } = await invoiceWith([400]);
  await prismadb.invoice_Activity.create({ data: { invoiceId: id, actorId: userId, action: "CREATED" } });
  const remove = () => prismadb.invoices.delete({ where: { id } });

  await expect(remove()).rejects.toMatchObject({ code: "P2003" });
  await prismadb.invoice_Payments.delete({ where: { id: paymentIds[0] } });
  await expect(remove()).rejects.toMatchObject({ code: "P2003" });
  expect(await stored(id)).toMatchObject({ payments: [] });
});
