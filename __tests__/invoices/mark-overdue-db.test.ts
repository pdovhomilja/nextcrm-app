/**
 * Daily overdue job on a real Postgres. DB-backed: CI runs it in the integration job.
 * The clock is fixed at noon UTC on 1 March 2026, so the day before is the last one of February.
 */
import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { markOverdueInvoices } from "@/lib/invoices/mark-overdue";
import { addPayment } from "@/actions/invoices/add-payment";
import { getUser } from "@/actions/get-user";

jest.mock("@/actions/get-user", () => ({ getUser: jest.fn() }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));

const NOW = new Date("2026-03-01T12:00:00Z");
const YESTERDAY = "2026-02-28T00:00:00Z";
const userId = randomUUID();
const accountId = randomUUID();

type Fixture = {
  status?: string;
  type?: "INVOICE" | "CREDIT_NOTE" | "PROFORMA";
  due?: string | null;
  total?: number;
  paid?: number;
};

async function invoice({ status = "SENT", type = "INVOICE", due = YESTERDAY, total = 100, paid = 0 }: Fixture = {}) {
  const { id } = await prismadb.invoices.create({
    data: {
      type, status: status as never, accountId, createdBy: userId, currency: "USD", dueDate: due && new Date(due),
      grandTotal: total, paidTotal: paid, balanceDue: total - paid,
    },
  });
  return id;
}

const read = (id: string) =>
  prismadb.invoices.findUniqueOrThrow({
    where: { id },
    select: { status: true, activity: { select: { action: true, actorId: true, meta: true } } },
  });

beforeAll(async () => {
  await prismadb.currency.upsert({ where: { code: "USD" }, update: {}, create: { code: "USD", name: "US Dollar", symbol: "$" } });
  await prismadb.users.create({ data: { id: userId, email: `${userId}@overdue.test`, role: "user" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: "Overdue Test Account" } });
  jest.mocked(getUser).mockResolvedValue({ id: userId, role: "user" } as never);
});

afterAll(async () => {
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await prismadb.crm_Accounts.delete({ where: { id: accountId } });
  await prismadb.users.delete({ where: { id: userId } });
  await prismadb.$disconnect();
});

it.each(["ISSUED", "SENT", "PARTIALLY_PAID"])("marks a %s invoice due yesterday and records it without an actor", async (from) => {
  const id = await invoice({ status: from, paid: from === "PARTIALLY_PAID" ? 40 : 0 });
  await markOverdueInvoices(NOW);
  expect(await read(id)).toEqual({
    status: "OVERDUE",
    activity: [{ action: "STATUS_CHANGED", actorId: null, meta: { from, to: "OVERDUE" } }],
  });
});

// Due dates carry any time of their day: the form stores midnight, issuing the time of the click.
it.each([
  ["today at midnight", "2026-03-01T00:00:00Z", "SENT"],
  ["today, late in the evening", "2026-03-01T23:59:59Z", "SENT"],
  ["tomorrow", "2026-03-02T00:00:00Z", "SENT"],
  ["never", null, "SENT"],
  ["yesterday, late in the evening", "2026-02-28T23:59:59Z", "OVERDUE"],
  ["last year", "2025-12-31T00:00:00Z", "OVERDUE"],
])("due %s", async (_, due, status) => {
  const id = await invoice({ due });
  await markOverdueInvoices(NOW);
  expect((await read(id)).status).toBe(status);
});

it.each<Fixture>([
  { status: "DRAFT" },
  { status: "PAID", paid: 100 },
  { status: "CANCELLED" },
  { status: "DISPUTED" },
  { status: "REFUNDED" },
  { status: "WRITTEN_OFF" },
  { type: "CREDIT_NOTE" },
  { type: "PROFORMA" },
  { total: 0 },
])("leaves %j alone", async (fixture) => {
  const id = await invoice(fixture);
  await markOverdueInvoices(NOW);
  expect(await read(id)).toEqual({ status: fixture.status ?? "SENT", activity: [] });
});

it("records one change when it runs again and when two runs overlap", async () => {
  const id = await invoice();
  await Promise.all([markOverdueInvoices(NOW), markOverdueInvoices(NOW)]);
  await markOverdueInvoices(NOW);
  expect((await read(id)).activity).toHaveLength(1);
});

it("does not overwrite a payment that is being recorded while it runs", async () => {
  const id = await invoice();
  let job!: Promise<number>;
  await prismadb.$transaction(async (tx) => {
    await tx.invoices.update({ where: { id }, data: { status: "PAID", paidTotal: 100, balanceDue: 0 } });
    const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    job = markOverdueInvoices(NOW);
    // Commit only once the job waits for this row. Asked outside the transaction, where the view is not frozen.
    for (let waiting = false; !waiting; ) {
      [{ waiting }] = await prismadb.$queryRaw<{ waiting: boolean }[]>`
        SELECT count(*) > 0 AS waiting FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
    }
  }, { timeout: 20_000 });
  await job;
  expect(await read(id)).toEqual({ status: "PAID", activity: [] });
});

it("a part payment takes it out of overdue until the next run, a full one for good", async () => {
  const id = await invoice();
  await markOverdueInvoices(NOW);
  const pay = (amount: number) => addPayment({ invoiceId: id, amount, paidAt: NOW, method: "Cash" });

  await pay(30);
  expect((await read(id)).status).toBe("PARTIALLY_PAID");
  await markOverdueInvoices(NOW);
  expect((await read(id)).status).toBe("OVERDUE");

  await pay(70);
  await markOverdueInvoices(NOW);
  expect((await read(id)).status).toBe("PAID");
});
