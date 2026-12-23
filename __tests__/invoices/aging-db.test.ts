/**
 * Receivables aging on a real Postgres: the groupBy in getInvoiceAging, its Decimal sums and the buckets.
 * DB-backed: CI runs it in the integration job.
 *
 * The clock is 21:00 UTC on Wednesday 1 April 2026. Counting back from that day, 30 days is 2 March, 31 is 1 March,
 * 60 is 31 January, 61 is 30 January, 90 is 1 January and 91 is 31 December 2025.
 */
import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { getInvoiceAging } from "@/app/[locale]/(routes)/invoices/data/get-invoices";

jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));

const NOW = new Date("2026-04-01T21:00:00Z");
const userId = randomUUID();
const otherUserId = randomUUID();
const accountId = randomUUID();

type Fixture = {
  status?: string;
  type?: "INVOICE" | "CREDIT_NOTE" | "PROFORMA";
  due: string | null;
  balance: string;
  paid?: string;
  currency?: string;
  createdBy?: string;
};

async function invoice({ status = "SENT", type = "INVOICE", due, balance, paid = "0", currency = "USD", createdBy = userId }: Fixture) {
  await prismadb.invoices.create({
    data: {
      type, status: status as never, accountId, createdBy, currency, dueDate: due && new Date(due),
      grandTotal: (Number(balance) + Number(paid)).toFixed(2), paidTotal: paid, balanceDue: balance,
    },
  });
}

beforeAll(async () => {
  for (const [code, name, symbol] of [["USD", "US Dollar", "$"], ["EUR", "Euro", "€"]]) {
    await prismadb.currency.upsert({ where: { code }, update: {}, create: { code, name, symbol } });
  }
  await prismadb.users.create({ data: { id: userId, email: `${userId}@aging.test`, role: "user" } });
  await prismadb.users.create({ data: { id: otherUserId, email: `${otherUserId}@aging.test`, role: "user" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: "Aging Test Account" } });
  jest.mocked(getSession).mockResolvedValue({ user: { id: userId } } as never);
});

afterAll(async () => {
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await prismadb.crm_Accounts.delete({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
  await prismadb.$disconnect();
});

it("sums the remaining balances by currency and bucket, with exact cents", async () => {
  await Promise.all([
    // current: due today (at midnight and, as older invoices may be, later that day) or later
    invoice({ due: "2026-04-01T00:00:00Z", balance: "50.25" }),
    invoice({ due: "2026-04-01T23:59:59Z", balance: "0.10" }),
    invoice({ status: "ISSUED", due: "2026-04-02T00:00:00Z", balance: "1.00" }),
    // 1-30 days: two invoices on the same due date are one group, summed by Postgres
    invoice({ due: "2026-03-31T00:00:00Z", balance: "0.10" }),
    invoice({ due: "2026-03-31T00:00:00Z", balance: "0.20" }),
    invoice({ status: "PARTIALLY_PAID", due: "2026-03-31T00:00:00Z", balance: "60.00", paid: "40.00" }),
    invoice({ status: "OVERDUE", due: "2026-03-02T00:00:00Z", balance: "0.01" }),
    // 31-60 days
    invoice({ status: "OVERDUE", due: "2026-03-01T00:00:00Z", balance: "6.00" }),
    invoice({ status: "OVERDUE", due: "2026-01-31T00:00:00Z", balance: "0.05" }),
    // 61-90 days
    invoice({ status: "OVERDUE", due: "2026-01-30T00:00:00Z", balance: "7.00" }),
    invoice({ status: "OVERDUE", due: "2026-01-01T00:00:00Z", balance: "0.50" }),
    // over 90 days, with a balance at the column's limit
    invoice({ status: "OVERDUE", due: "2025-12-31T00:00:00Z", balance: "999999999999.99" }),
    invoice({ status: "OVERDUE", due: "2025-12-31T00:00:00Z", balance: "8.00" }),
    // no due date: one null group
    invoice({ due: null, balance: "9.99" }),
    invoice({ due: null, balance: "0.01" }),
    // another currency stays separate
    invoice({ currency: "EUR", due: "2026-04-02T00:00:00Z", balance: "11.00" }),
    invoice({ currency: "EUR", status: "OVERDUE", due: "2025-01-01T00:00:00Z", balance: "0.33" }),
  ]);

  await expect(getInvoiceAging(NOW)).resolves.toEqual([
    { currency: "EUR", balances: ["11.00", null, null, null, "0.33", null] },
    { currency: "USD", balances: ["51.35", "60.31", "6.05", "7.50", "1000000000007.99", "10.00"] },
  ]);
});

it("leaves out what the customer does not owe and invoices the caller cannot read", async () => {
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await Promise.all([
    invoice({ status: "PAID", due: "2026-03-31T00:00:00Z", balance: "0", paid: "100.00" }),
    invoice({ status: "SENT", due: "2026-03-01T00:00:00Z", balance: "0", paid: "100.00" }),
    invoice({ status: "DRAFT", due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ status: "CANCELLED", due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ status: "DISPUTED", due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ status: "WRITTEN_OFF", due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ type: "CREDIT_NOTE", due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ type: "PROFORMA", due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ createdBy: otherUserId, due: "2026-03-31T00:00:00Z", balance: "100.00" }),
    invoice({ due: "2026-03-31T00:00:00Z", balance: "2.50" }),
  ]);

  await expect(getInvoiceAging(NOW)).resolves.toEqual([
    { currency: "USD", balances: [null, "2.50", null, null, null, null] },
  ]);
});
