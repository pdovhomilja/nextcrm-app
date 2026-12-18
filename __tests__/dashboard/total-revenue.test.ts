/**
 * Dashboard "Total revenue" card. DB-backed: CI runs it in the integration job.
 *
 * Revenue = money received: paidTotal of INVOICE minus paidTotal of
 * CREDIT_NOTE, only in status ISSUED, PARTIALLY_PAID, OVERDUE or PAID,
 * converted to the display currency like "Expected revenue". The real action runs against
 * Postgres with only the session mocked. Fixture currencies are random codes
 * so other suites' invoices in the shared DB never land in the totals.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { getTotalRevenue } from "@/actions/dashboard/get-total-revenue";

const tag = randomUUID().slice(0, 8);
const U = { rep: randomUUID(), other: randomUUID(), fx: randomUUID(), partner: randomUUID() };
const ACC = { rep: randomUUID(), partner: randomUUID() };
const invoiceIds: string[] = [];

// Three fixture currency codes nobody else uses.
const code = () => "Q" + randomUUID().replace(/[^a-f]/g, "").slice(0, 2).toUpperCase().padEnd(2, "Z");
let MAIN = "";
let RATED = "";
let NORATE = "";

const signInAs = (userId: string) =>
  (getSession as jest.Mock).mockResolvedValue({ user: { id: userId } });

async function invoice(data: {
  type?: "INVOICE" | "CREDIT_NOTE" | "PROFORMA";
  status: string;
  paid: number;
  currency?: string;
  accountId?: string;
  by?: string;
}) {
  const row = await prismadb.invoices.create({
    data: {
      type: data.type ?? "INVOICE",
      status: data.status as never,
      paidTotal: data.paid,
      grandTotal: data.paid,
      currency: data.currency ?? MAIN,
      accountId: data.accountId ?? ACC.rep,
      createdBy: data.by ?? U.rep,
    },
  });
  invoiceIds.push(row.id);
}

beforeAll(async () => {
  const used = new Set((await prismadb.currency.findMany({ select: { code: true } })).map((c) => c.code));
  const fresh = () => {
    let c = code();
    while (used.has(c)) c = code();
    used.add(c);
    return c;
  };
  [MAIN, RATED, NORATE] = [fresh(), fresh(), fresh()];
  for (const c of [MAIN, RATED, NORATE]) {
    await prismadb.currency.create({ data: { code: c, name: `${c}-${tag}`, symbol: "Q" } });
  }
  await prismadb.exchangeRate.create({ data: { fromCurrency: RATED, toCurrency: MAIN, rate: 2 } });

  await prismadb.users.createMany({
    data: [
      { id: U.rep, email: `rep-${tag}@revenue.test`, name: `rep-${tag}`, role: "user", userStatus: "ACTIVE" },
      { id: U.other, email: `other-${tag}@revenue.test`, name: `other-${tag}`, role: "user", userStatus: "ACTIVE" },
      { id: U.fx, email: `fx-${tag}@revenue.test`, name: `fx-${tag}`, role: "user", userStatus: "ACTIVE" },
      { id: U.partner, email: `p-${tag}@revenue.test`, name: `p-${tag}`, role: "partner", userStatus: "ACTIVE" },
    ],
  });
  await prismadb.crm_Accounts.create({
    data: { id: ACC.rep, v: 0, name: `rep-${tag}`, assigned_to: U.rep, createdBy: U.rep },
  });
  await prismadb.crm_Accounts.create({
    data: {
      id: ACC.partner, v: 0, name: `partner-${tag}`, assigned_to: U.other, createdBy: U.other,
      partnerUserId: U.partner,
    },
  });

  // Counted.
  await invoice({ status: "PAID", paid: 100 });
  await invoice({ status: "PARTIALLY_PAID", paid: 30 });
  await invoice({ status: "ISSUED", paid: 7 });
  await invoice({ status: "OVERDUE", paid: 11 }); // partly paid, then past its due date
  await invoice({ type: "CREDIT_NOTE", status: "PAID", paid: 20 });
  // Not counted: other statuses, proforma, cancelled credit note.
  for (const status of ["DRAFT", "SENT", "CANCELLED", "DISPUTED", "REFUNDED", "WRITTEN_OFF"]) {
    await invoice({ status, paid: 1000 });
  }
  await invoice({ type: "PROFORMA", status: "PAID", paid: 1000 });
  await invoice({ type: "CREDIT_NOTE", status: "CANCELLED", paid: 1000 });
  // Another user's paid invoice: a `user` reads only his own.
  await invoice({ status: "PAID", paid: 1000, by: U.other });

  // Currencies: one with a rate to MAIN, one without (added unconverted,
  // as getExpectedRevenue does).
  await invoice({ status: "PAID", paid: 10, by: U.fx });
  await invoice({ status: "PAID", paid: 50, currency: RATED, by: U.fx });
  await invoice({ type: "CREDIT_NOTE", status: "PAID", paid: 5, currency: RATED, by: U.fx });
  await invoice({ status: "PAID", paid: 9, currency: NORATE, by: U.fx });

  // The partner reads the invoices of his account only.
  await invoice({ status: "PAID", paid: 40, accountId: ACC.partner, by: U.other });
});

afterAll(async () => {
  await prismadb.invoices.deleteMany({ where: { id: { in: invoiceIds } } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: Object.values(ACC) } } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(U) } } });
  await prismadb.exchangeRate.deleteMany({ where: { fromCurrency: RATED } });
  await prismadb.currency.deleteMany({ where: { code: { in: [MAIN, RATED, NORATE] } } });
  await prismadb.$disconnect();
});

describe("getTotalRevenue", () => {
  it("sums money received on invoices, minus credit notes, in counted statuses only", async () => {
    signInAs(U.rep);
    // 100 + 30 + 7 + 11 - 20
    expect(await getTotalRevenue(MAIN)).toBe(128);
  });

  it("converts each currency to the display currency; no rate adds the amount as is", async () => {
    signInAs(U.fx);
    // 10 + (50 - 5) * 2 + 9
    expect(await getTotalRevenue(MAIN)).toBe(109);
  });

  it("a partner gets only the revenue of his accounts", async () => {
    signInAs(U.partner);
    expect(await getTotalRevenue(MAIN)).toBe(40);
  });

  it("returns 0 when nobody is signed in", async () => {
    (getSession as jest.Mock).mockResolvedValue(null);
    expect(await getTotalRevenue(MAIN)).toBe(0);
  });
});
