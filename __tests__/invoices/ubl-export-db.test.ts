/**
 * The UBL and ISDOC files of issued invoices and the VAT check at issuing, on a real Postgres, with only the session, the
 * exchange rate, the PDF file, the storage and the invoice settings replaced. DB-backed: CI runs it in the
 * integration job. The content of a file is tested in __tests__/lib/invoices/ubl.test.ts and
 * isdoc.test.ts.
 */
const session = { id: "", role: "user" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => (session.id ? { user: session } : null)) }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => session) }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: jest.fn(async () => 1) }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: jest.fn(async () => Buffer.from("pdf")) }));
jest.mock("@/lib/invoices/storage", () => ({ uploadInvoicePdf: jest.fn(async () => "invoices/test.pdf"), getInvoiceLogo: jest.fn() }));

import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import JSZip from "jszip";
import { NextRequest } from "next/server";
import { addPayment } from "@/actions/invoices/add-payment";
import { exportEInvoices } from "@/actions/invoices/export-e-invoices";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { GET as GET_ISDOC } from "@/app/api/invoices/[invoiceId]/isdoc/route";
import { GET } from "@/app/api/invoices/[invoiceId]/ubl/route";
import { fetchFxRate } from "@/lib/invoices/fx";
import { deleteInvoices } from "./delete-invoices";
import { createInvoice } from "./saved-invoice";
import { prismadb } from "@/lib/prisma";

const TAG = `ubl-${randomUUID()}`;
const CURRENCY = "ZQU";
const accountId = randomUUID(); // set here: an undefined id in the cleanup would delete every invoice
const users = { user: "", other: "", manager: "", partner: "" };
let seriesId: string;
let standard: string;
let exempt: string;

const as = (who: keyof typeof users) => Object.assign(session, { id: users[who], role: who === "other" ? "user" : who });

beforeAll(async () => {
  for (const who of ["user", "other", "manager", "partner"] as const) {
    const role = who === "other" ? "user" : who;
    users[who] = (await prismadb.users.create({ data: { email: `${TAG}-${who}@example.com`, role, userStatus: "ACTIVE" } })).id;
  }
  await prismadb.crm_Accounts.create({
    data: { id: accountId, v: 0, name: TAG, assigned_to: users.user, billing_city: "Brno", billing_country: "Czechia", vat: "CZ87654321" },
  });
  seriesId = (await prismadb.invoice_Series.create({ data: { name: TAG, prefixTemplate: `${TAG}/{####}` } })).id;
  await prismadb.currency.create({ data: { code: CURRENCY, name: CURRENCY, symbol: CURRENCY } });
  const rate = (data: { rate: number; vatCategory?: string; exemptionReason?: string }) =>
    prismadb.invoice_TaxRates.create({ data: { name: TAG, active: false, ...data } });
  standard = (await rate({ rate: 21, vatCategory: "S" })).id;
  exempt = (await rate({ rate: 0, vatCategory: "E", exemptionReason: "Insurance" })).id;
  // The suites beside this one share the only row of settings
  jest.spyOn(prismadb.invoice_Settings, "findFirst").mockResolvedValue({
    baseCurrency: CURRENCY, defaultDueDays: 14, companyName: "Seller", companyCountry: "CZ", companyVatId: "CZ12345678",
  } as never);
});

afterAll(async () => {
  await deleteInvoices({ accountId });
  await prismadb.invoice_TaxRates.deleteMany({ where: { name: TAG } });
  await prismadb.invoice_Series.delete({ where: { id: seriesId } });
  await prismadb.crm_Accounts.delete({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(users) } } });
  await prismadb.currency.delete({ where: { code: CURRENCY } });
  await prismadb.$disconnect();
});

beforeEach(() => as("user"));

const draft = async (lines: object[], type = "INVOICE") => {
  const lineItems = lines.map((fields, position) => ({
    position, description: `Item ${position + 1}`, quantity: 1, unitPrice: 100, discountPercent: 0, taxRateId: standard, unitCode: "C62", ...fields,
  }));
  return (await createInvoice({ type, accountId, seriesId, currency: CURRENCY, lineItems })).id;
};

/** The suites that run beside this one issue invoices too, and Postgres may refuse one of them more often than the action tries */
async function issue(invoiceId: string, issueDate = "2031-05-10") {
  for (let attempt = 1; ; attempt++) {
    try {
      return await issueInvoice({ invoiceId, issueDate });
    } catch (e) {
      if (attempt === 5 || !/write conflict/i.test(String(e))) throw e;
    }
  }
}
async function issued(lines: object[], issueDate?: string, type?: string) {
  const result = await issue(await draft(lines, type), issueDate);
  if ("error" in result) throw new Error(result.error);
  return result as { id: string; number: string };
}

const giveToOther = ({ id }: { id: string }) => prismadb.invoices.update({ where: { id }, data: { createdBy: users.other } });

const download = (invoiceId: string) =>
  GET(new NextRequest(`http://localhost/api/invoices/${invoiceId}/ubl`), { params: Promise.resolve({ invoiceId }) });

describe("the file of one invoice", () => {
  it("has the rate and category it was issued with, not the ones the tax rate got since", async () => {
    const taxRateId = (await prismadb.invoice_TaxRates.create({ data: { name: TAG, rate: 21, vatCategory: "S", active: false } })).id;
    const { id, number } = await issued([{ taxRateId }]);
    await prismadb.invoice_TaxRates.update({ where: { id: taxRateId }, data: { rate: 0, vatCategory: "E", exemptionReason: "Changed" } });
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { billing_country: "Austria" } });
    const response = await download(id);
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { billing_country: "Czechia" } });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe(`attachment; filename*=UTF-8''${number.replace("/", "-")}.xml`);
    const xml = await response.text();
    expect(xml).toContain(`<cbc:ID>${number}</cbc:ID><cbc:IssueDate>2031-05-10</cbc:IssueDate><cbc:DueDate>2031-05-24</cbc:DueDate>`);
    expect(xml).toContain("<cbc:ID>S</cbc:ID><cbc:Percent>21</cbc:Percent>");
    expect(xml).not.toMatch(/Changed|>E<|>AT</);
  });

  it("shows a payment", async () => {
    const { id } = await issued([{}]);
    await addPayment({ invoiceId: id, amount: 21.5, paidAt: new Date(), method: "Cash" });
    expect(await (await download(id)).text()).toMatch(/<cbc:PrepaidAmount[^>]*>21\.50<.*<cbc:PayableAmount[^>]*>99\.50</);
  });

  it("is not made while data is missing: the answer says which", async () => {
    const { id } = await issued([{ unitCode: null }]);
    const response = await download(id);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ problems: [{ code: "LINE_UNIT", line: 1, item: "Item 1" }] });
  });

  it("is given to the same people as the PDF", async () => {
    const { id } = await issued([{}]);
    const status = async () => (await download(id)).status;
    expect(await status()).toBe(200);
    as("manager");
    expect(await status()).toBe(200);
    as("other");
    expect(await status()).toBe(404);
    as("partner"); // not his account
    expect(await status()).toBe(404);
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { partnerUserId: users.partner } });
    expect(await status()).toBe(200);
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { partnerUserId: null } });
    session.id = "";
    expect(await status()).toBe(401);
  });

  it("does not exist for a draft", async () => {
    expect((await download(await draft([{}]))).status).toBe(404);
  });
});

describe("the export of a date range", () => {
  const files = async (zip: string | null) => Object.keys((await JSZip.loadAsync(zip!, { base64: true })).files).sort();
  const fileOf = ({ number }: { number: string | null }) => `${number?.replace("/", "-")}.xml`;

  it("holds the good invoices, and names the others with the reason", async () => {
    const first = await issued([{}], "2032-01-01");
    const last = await issued([{ taxRateId: exempt }], "2032-01-31", "CREDIT_NOTE");
    const bad = await issued([{ taxRateId: null }], "2032-01-15");
    const proforma = await issued([{}], "2032-01-16", "PROFORMA");
    await issued([{}], "2031-12-31");
    await issued([{}], "2032-02-01");
    await draft([{}]);
    await giveToOther(await issued([{}], "2032-01-10"));

    const result = await exportEInvoices({ from: "2032-01-01", to: "2032-01-31", format: "ubl" });
    expect(result.exported).toBe(2);
    expect(result.leftOut).toEqual([
      { id: bad.id, number: bad.number, problems: [{ code: "LINE_CATEGORY", line: 1, item: "Item 1" }] },
      { id: proforma.id, number: proforma.number, problems: [{ code: "PROFORMA" }] },
    ]);
    expect(await files(result.zip)).toEqual([fileOf(first), fileOf(last)].sort());
    const zip = await JSZip.loadAsync(result.zip!, { base64: true });
    expect(await zip.file(fileOf(last))!.async("string")).toContain("<cbc:CreditNoteTypeCode>381<");
  });

  it("holds the invoices of others for a manager, and is refused to a partner", async () => {
    const { number } = await giveToOther(await issued([{}], "2033-01-10"));
    const range = { from: "2033-01-01", to: "2033-01-31", format: "ubl" };
    expect(await exportEInvoices(range)).toEqual({ zip: null, exported: 0, leftOut: [] });
    as("manager");
    expect(await files((await exportEInvoices(range)).zip)).toContain(fileOf({ number }));
    as("partner");
    await expect(exportEInvoices(range)).rejects.toThrow();
  });

  it("keeps two invoices whose numbers give the same file name", async () => {
    const [a, b] = [await issued([{}], "2034-01-10"), await issued([{}], "2034-01-11")];
    await prismadb.invoices.update({ where: { id: a.id }, data: { number: `${TAG}/x` } });
    await prismadb.invoices.update({ where: { id: b.id }, data: { number: `${TAG}-x` } });
    const result = await exportEInvoices({ from: "2034-01-01", to: "2034-12-31", format: "ubl" });
    expect(await files(result.zip)).toEqual([`${TAG}-x-2.xml`, `${TAG}-x.xml`]);
  });
});

describe("issuing", () => {
  const status = async (id: string) => (await prismadb.invoices.findUniqueOrThrow({ where: { id } })).status;

  it.each<[string, { rate?: "exempt" | null; vatCategory: string; exemptionReason?: string }, string]>([
    ["S at 0 %", { rate: "exempt", vatCategory: "S" }, "LINE_RATE"],
    ["S without a tax rate", { rate: null, vatCategory: "S" }, "LINE_RATE"],
    ["Z at 21 %", { vatCategory: "Z" }, "LINE_RATE"],
    ["E at 21 %", { vatCategory: "E", exemptionReason: "x" }, "LINE_RATE"],
    ["AE at 21 %", { vatCategory: "AE", exemptionReason: "x" }, "LINE_RATE"],
    ["K at 21 %", { vatCategory: "K", exemptionReason: "x" }, "LINE_RATE"],
    ["G at 21 %", { vatCategory: "G", exemptionReason: "x" }, "LINE_RATE"],
    ["O at 21 %", { vatCategory: "O", exemptionReason: "x" }, "LINE_RATE"],
    ["E without a reason", { rate: null, vatCategory: "E" }, "LINE_REASON"],
    ["AE without a reason", { rate: null, vatCategory: "AE", exemptionReason: " " }, "LINE_REASON"],
    ["K without a reason", { rate: null, vatCategory: "K" }, "LINE_REASON"],
    ["G without a reason", { rate: null, vatCategory: "G" }, "LINE_REASON"],
    ["O without a reason", { rate: "exempt", vatCategory: "O" }, "LINE_REASON"], // not the reason of the tax rate, which is for E
  ])("refuses %s and names the line", async (_name, { rate, ...treatment }, error) => {
    const id = await draft([{}, { ...treatment, ...(rate !== undefined && { taxRateId: rate && exempt }) }]);
    expect(await issue(id)).toEqual({ error, line: 2, item: "Item 2" });
    expect(await status(id)).toBe("DRAFT");
  });

  it("refuses what the tax rate brings, too", async () => {
    const taxRateId = (await prismadb.invoice_TaxRates.create({ data: { name: TAG, rate: 0, vatCategory: "AE", active: false } })).id;
    expect(await issue(await draft([{ taxRateId }]))).toEqual({ error: "LINE_REASON", line: 1, item: "Item 1" });
  });

  it("takes a text or a code as the reason, and Z without one", async () => {
    const id = await draft([
      { taxRateId: null, vatCategory: "AE", vatexCode: "VATEX-EU-AE" }, { taxRateId: exempt }, { taxRateId: null, vatCategory: "Z" }, {},
    ]);
    expect(await issue(id)).toMatchObject({ status: "ISSUED" });
  });

  it("does not ask for a category", async () => {
    const rate = (percent: number) => prismadb.invoice_TaxRates.create({ data: { name: TAG, rate: percent, active: false } });
    const id = await draft([{ taxRateId: null }, { taxRateId: (await rate(0)).id }, { taxRateId: (await rate(21)).id, exemptionReason: "x" }]);
    expect(await issue(id)).toMatchObject({ status: "ISSUED", grandTotal: 321 });
  });
});

describe("the ISDOC files", () => {
  const settings = {
    baseCurrency: "CZK", defaultDueDays: 14, companyName: "Seller", companyCountry: "CZ", companyVatId: "CZ12345678", companyRegNo: "12345678",
  };
  const download = (invoiceId: string) =>
    GET_ISDOC(new NextRequest(`http://localhost/api/invoices/${invoiceId}/isdoc`), { params: Promise.resolve({ invoiceId }) });

  it("have the amounts in the domestic currency at the rate stored at issuing, and the same access as the PDF", async () => {
    jest.mocked(prismadb.invoice_Settings.findFirst).mockResolvedValue(settings as never);
    jest.mocked(fetchFxRate).mockResolvedValueOnce(new Decimal("24.5"));
    const { id, number } = await issued([{}], "2035-01-10");
    const response = await download(id);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe(`attachment; filename*=UTF-8''${number.replace("/", "-")}.isdoc`);
    const xml = await response.text();
    expect(xml).toContain(`<LocalCurrencyCode>CZK</LocalCurrencyCode><ForeignCurrencyCode>${CURRENCY}</ForeignCurrencyCode><CurrRate>24.5</CurrRate>`);
    expect(xml).toContain("<PayableAmount>2964.50</PayableAmount><PayableAmountCurr>121.00</PayableAmountCurr>");

    const result = await exportEInvoices({ from: "2035-01-01", to: "2035-01-31", format: "isdoc" });
    expect(result).toMatchObject({ exported: 1, leftOut: [] });
    const zip = await JSZip.loadAsync(result.zip!, { base64: true });
    expect(await zip.file(`${number.replace("/", "-")}.isdoc`)!.async("string")).toBe(xml);

    as("other");
    expect((await download(id)).status).toBe(404);
    as("partner"); // not his account
    expect((await download(id)).status).toBe(404);
  });
});
