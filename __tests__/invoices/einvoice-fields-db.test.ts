/**
 * The unit code, VAT category and exemption reason of invoice lines, from the draft to the issued invoice, on a real
 * Postgres, with only the session, the exchange rate, the PDF file and the storage replaced. DB-backed: CI runs it in
 * the integration job.
 */
const session = { id: "" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => ({ ...session, role: "admin" })) }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: jest.fn(async () => 1) }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: jest.fn(async () => Buffer.from("pdf")) }));
jest.mock("@/lib/invoices/storage", () => ({ uploadInvoicePdf: jest.fn(async () => "invoices/test.pdf") }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { createInvoice } from "@/actions/invoices/create-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { createInvoiceSchedule, updateInvoiceSchedule } from "@/actions/invoices/invoice-schedules";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { DELETE, PATCH } from "@/app/api/admin/invoices/tax-rates/[id]/route";
import { POST } from "@/app/api/admin/invoices/tax-rates/route";
import { runSchedules } from "@/lib/invoices/schedules";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";

const TAG = `einvoice-${randomUUID()}`;
const CURRENCY = "ZQE";
const accountId = randomUUID(); // set here: an undefined id in the cleanup would delete every invoice
const productId = randomUUID();
let seriesId: string;

beforeAll(async () => {
  const user = await prismadb.users.create({ data: { email: `${TAG}@example.com`, role: "admin", userStatus: "ACTIVE" } });
  session.id = user.id;
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: TAG } });
  seriesId = (await prismadb.invoice_Series.create({ data: { name: TAG, prefixTemplate: `${TAG}-{####}` } })).id;
  await prismadb.currency.create({ data: { code: CURRENCY, name: CURRENCY, symbol: CURRENCY } });
  await prismadb.crm_Products.create({
    data: { id: productId, name: TAG, type: "SERVICE", unit_price: 10, currency: CURRENCY, unit_code: "HUR" },
  });
  if (!(await prismadb.invoice_Settings.findFirst())) {
    await prismadb.invoice_Settings.create({ data: { baseCurrency: "EUR" } });
  }
});

afterAll(async () => {
  await deleteInvoices({ accountId });
  await prismadb.invoice_Schedules.deleteMany({ where: { accountId } });
  await prismadb.invoice_TaxRates.deleteMany({ where: { name: TAG } });
  await prismadb.invoice_Series.delete({ where: { id: seriesId } });
  await prismadb.crm_Products.delete({ where: { id: productId } });
  await prismadb.crm_Accounts.delete({ where: { id: accountId } });
  await prismadb.users.delete({ where: { id: session.id } });
  await prismadb.currency.delete({ where: { code: CURRENCY } });
  await prismadb.$disconnect();
});

const RATE_URL = "http://localhost/api/admin/invoices/tax-rates";
const send = (method: string, body?: object) => new NextRequest(RATE_URL, { method, body: body && JSON.stringify(body) });
const withId = (id: string) => ({ params: Promise.resolve({ id }) });

const EXEMPT = { vatCategory: "E", exemptionReason: "Insurance, Art. 135", vatexCode: "VATEX-EU-135-1A" };
const REVERSE = { vatCategory: "AE", exemptionReason: "Reverse charge", vatexCode: "VATEX-EU-AE" };
const EMPTY = { vatCategory: null, exemptionReason: null, vatexCode: null };

/** What Admin > Invoices > Tax rates sends for a new rate. Not active, so that no other suite picks it up */
async function addRate(rate: number, treatment: object = EMPTY): Promise<string> {
  const response = await POST(send("POST", { name: TAG, rate, isDefault: false, active: false, ...treatment }));
  expect(response.status).toBe(201);
  return (await response.json()).data.id;
}
const changeRate = async (id: string, change: object) => (await PATCH(send("PATCH", change), withId(id))).status;

const line = (fields: object) =>
  ({ position: 0, description: "Policy", quantity: 1, unitPrice: 100, discountPercent: 0, ...fields });

const draftOf = async (lines: object[], overrides: object = {}) => {
  const lineItems = lines.map((fields, position) => line({ position, ...fields }));
  return (await createInvoice({ type: "INVOICE", accountId, seriesId, currency: CURRENCY, lineItems, ...overrides })).id;
};
const draft = (fields: object, overrides?: object) => draftOf([fields], overrides);

/** The suites that run beside this one issue invoices too, and Postgres may refuse one of them more often than the action tries */
async function issue(id: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const issued = await issueInvoice({ invoiceId: id });
      if ("error" in issued) throw new Error(issued.error);
      return;
    } catch (e) {
      if (attempt === 5 || !/write conflict/i.test(String(e))) throw e;
    }
  }
}

const FIELDS = { unitCode: true, vatCategory: true, exemptionReason: true, vatexCode: true } as const;
const storedLines = (invoiceId: string) =>
  prismadb.invoice_LineItems.findMany({ where: { invoiceId }, select: FIELDS, orderBy: { position: "asc" } });
async function stored(invoiceId: string) {
  const [only, ...more] = await storedLines(invoiceId);
  expect(more).toEqual([]);
  return only;
}

describe("the VAT category of a line", () => {
  it("comes from the tax rate as it is when the invoice is issued, and stays after that", async () => {
    const taxRateId = await addRate(0);
    const id = await draft({ taxRateId, unitCode: "C62" });
    expect(await changeRate(taxRateId, EXEMPT)).toBe(200);
    expect(await stored(id)).toEqual({ unitCode: "C62", ...EMPTY });

    await issue(id);
    expect(await stored(id)).toEqual({ unitCode: "C62", ...EXEMPT });

    expect(await changeRate(taxRateId, { rate: 21, vatCategory: "S", exemptionReason: null, vatexCode: null })).toBe(200);
    expect(await stored(id)).toEqual({ unitCode: "C62", ...EXEMPT });
    expect((await DELETE(send("DELETE"), withId(taxRateId))).status).toBe(200);
    expect(await stored(id)).toEqual({ unitCode: "C62", ...EXEMPT });
  });

  it("entered by the user is never replaced by the one of the tax rate", async () => {
    const taxRateId = await addRate(0, EXEMPT);
    const id = await draftOf([{ taxRateId, ...REVERSE }, { taxRateId, vatCategory: "O", vatexCode: "VATEX-EU-O" }]);
    await changeRate(taxRateId, { active: true });
    await changeRate(taxRateId, { active: false, exemptionReason: "Another" });
    await issue(id);
    expect(await storedLines(id)).toEqual([
      { unitCode: null, ...REVERSE },
      { unitCode: null, ...EMPTY, vatCategory: "O", vatexCode: "VATEX-EU-O" }, // not the reason of the other category
    ]);
  });

  it("stays empty, and the invoice is issued, when neither the line nor the tax rate has one", async () => {
    const id = await draftOf([{ taxRateId: await addRate(0) }, { taxRateId: await addRate(21) }, {}]);
    await issue(id);
    expect(await storedLines(id)).toEqual(Array(3).fill({ unitCode: null, ...EMPTY }));
  });

  it("stays empty when the tax rate it would come from is deleted before the invoice is issued", async () => {
    const taxRateId = await addRate(0, EXEMPT);
    const id = await draftOf([{ taxRateId }, { taxRateId, ...REVERSE }]);
    expect((await DELETE(send("DELETE"), withId(taxRateId))).status).toBe(200);
    await issue(id);
    expect(await storedLines(id)).toEqual([{ unitCode: null, ...EMPTY }, { unitCode: null, ...REVERSE }]);
  });
});

it("keeps the unit of the line when its product gets another one or is archived", async () => {
  const id = await draft({ productId, unitCode: "HUR" });
  await prismadb.crm_Products.update({ where: { id: productId }, data: { unit_code: "DAY", status: "ARCHIVED" } });
  await issue(id);
  expect(await stored(id)).toEqual({ unitCode: "HUR", ...EMPTY });
});

it("saves the fields when a draft is edited, and empties them again", async () => {
  const id = await draft({});
  await updateInvoice(id, { lineItems: [line({ unitCode: "KGM", ...REVERSE })] });
  expect(await stored(id)).toEqual({ unitCode: "KGM", ...REVERSE });
  await updateInvoice(id, { lineItems: [line({ unitCode: null, ...EMPTY })] });
  expect(await stored(id)).toEqual({ unitCode: null, ...EMPTY });
});

it("copies the fields into a duplicate, also of an issued credit note", async () => {
  const taxRateId = await addRate(0, EXEMPT);
  const id = await draft({ taxRateId, unitCode: "MTK" }, { type: "CREDIT_NOTE" });
  const ofDraft = await duplicateInvoice(id);
  expect(await stored(ofDraft.id)).toEqual({ unitCode: "MTK", ...EMPTY }); // still as on the tax rate
  await issue(id);
  const ofIssued = await duplicateInvoice(id);
  expect(ofIssued.type).toBe("CREDIT_NOTE");
  expect(await stored(ofIssued.id)).toEqual({ unitCode: "MTK", ...EXEMPT });
});

it("puts the fields of a recurring invoice on its drafts", async () => {
  const taxRateId = (await prismadb.invoice_TaxRates.create({ data: { name: TAG, rate: 0, ...EXEMPT } })).id;
  const today = new Date().toISOString().slice(0, 10);
  const input = { currency: CURRENCY, frequency: "MONTHLY", startDate: today };
  const created = await createInvoiceSchedule({ ...input, accountId, lineItems: [line({ taxRateId, unitCode: "MON", ...REVERSE })] });
  if ("error" in created) throw new Error(created.error);
  const inherited = await createInvoiceSchedule({ ...input, accountId, lineItems: [line({ taxRateId })] });
  if ("error" in inherited) throw new Error(inherited.error);
  const changed = await updateInvoiceSchedule(inherited.id, { ...input, lineItems: [line({ taxRateId, unitCode: "ANN" })] });
  expect(changed).toEqual({ id: inherited.id });

  // Two days on: today may still be yesterday in the time zone of the app
  expect((await runSchedules([created.id, inherited.id], new Date(Date.now() + 2 * 86400000))).failed).toEqual([]);
  const own = await prismadb.invoices.findFirstOrThrow({ where: { scheduleId: created.id } });
  const from = await prismadb.invoices.findFirstOrThrow({ where: { scheduleId: inherited.id } });
  expect(await stored(own.id)).toEqual({ unitCode: "MON", ...REVERSE });
  expect(await stored(from.id)).toEqual({ unitCode: "ANN", ...EMPTY });
  await prismadb.invoices.update({ where: { id: from.id }, data: { seriesId } });
  await issue(from.id);
  expect(await stored(from.id)).toEqual({ unitCode: "ANN", ...EXEMPT });
});

it("refuses codes that are not in the lists", async () => {
  await expect(draft({ unitCode: "PCS" })).rejects.toThrow("unitCode");
  await expect(draft({ vatCategory: "X" })).rejects.toThrow("vatCategory");
  await expect(draft({ vatCategory: "E", vatexCode: "Art. 135" })).rejects.toThrow("vatexCode");
  const taxRateId = await addRate(0, EXEMPT);
  expect(await changeRate(taxRateId, { vatCategory: "X" })).toBe(400);
  expect((await POST(send("POST", { name: TAG, rate: 0, vatexCode: "135" }))).status).toBe(400);
  expect(await prismadb.invoice_TaxRates.findUnique({ where: { id: taxRateId } })).toMatchObject(EXEMPT);
});
