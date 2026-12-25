/**
 * The amounts of the lines when an invoice is issued, on a real Postgres, with only the session, the exchange rate,
 * the PDF file and the storage replaced. DB-backed: CI runs it in the integration job.
 *
 * The amounts are worked out by hand; every line is rounded half up to two decimals:
 *   desk    3 × 33.33 - 10 % = 89.991 → 89.99   VAT 21 %: 18.90, 23 %: 20.70 (20.6977)
 *   chair   1 × 200                             VAT 12 %: 24.00
 *   permit  2 × 50                              no tax rate
 *   screw   1 × 0.50                            VAT 21 %: 0.11 (0.105), 23 %: 0.12 (0.115)
 */
const session = { id: "" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => ({ ...session, role: "admin" })) }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: jest.fn(async () => 1) }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: jest.fn(async () => Buffer.from("pdf")) }));
jest.mock("@/lib/invoices/storage", () => ({ getInvoiceLogo: jest.fn(), uploadInvoicePdf: jest.fn(async () => "invoices/test.pdf") }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { createInvoice } from "@/actions/invoices/create-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { regenerateInvoicePdf } from "@/actions/invoices/regenerate-pdf";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { DELETE, PATCH } from "@/app/api/admin/invoices/tax-rates/[id]/route";
import { fetchFxRate } from "@/lib/invoices/fx";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";

const TAG = `line-amounts-${randomUUID()}`;
const CURRENCIES = ["EUR", "JPY", "KWD"];
const accountId = randomUUID(); // set here: an undefined id in the cleanup would delete every invoice
let seriesId: string;
let addedCurrencies: string[];

beforeAll(async () => {
  const user = await prismadb.users.create({ data: { email: `${TAG}@example.com`, role: "admin" } });
  session.id = user.id;
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: TAG } });
  seriesId = (await prismadb.invoice_Series.create({ data: { name: TAG, prefixTemplate: `${TAG}-{####}` } })).id;

  const known = await prismadb.currency.findMany({ where: { code: { in: CURRENCIES } } });
  addedCurrencies = CURRENCIES.filter((code) => !known.some((c) => c.code === code));
  await prismadb.currency.createMany({
    data: addedCurrencies.map((code) => ({ code, name: code, symbol: code })),
    skipDuplicates: true,
  });
  if (!(await prismadb.invoice_Settings.findFirst())) {
    await prismadb.invoice_Settings.create({ data: { baseCurrency: "EUR" } });
  }
});

afterAll(async () => {
  await deleteInvoices({ accountId });
  await prismadb.invoice_TaxRates.deleteMany({ where: { name: TAG } });
  await prismadb.invoice_Series.delete({ where: { id: seriesId } });
  await prismadb.crm_Accounts.delete({ where: { id: accountId } });
  await prismadb.users.delete({ where: { id: session.id } });
  await prismadb.currency.deleteMany({ where: { code: { in: addedCurrencies.filter((code) => code !== "EUR") } } });
  await prismadb.$disconnect();
});

beforeEach(() => jest.mocked(renderInvoicePdf).mockClear());

/** Not active, so that no other suite picks it up */
const addRate = async (rate: number) =>
  (await prismadb.invoice_TaxRates.create({ data: { name: TAG, rate, active: false } })).id;

const RATE_URL = "http://localhost/api/admin/invoices/tax-rates/x";
/** What Admin > Invoices > Tax rates sends */
async function changeRate(id: string, rate: number) {
  const request = new NextRequest(RATE_URL, {
    method: "PATCH",
    body: JSON.stringify({ name: TAG, rate, isDefault: false, active: false }),
  });
  expect((await PATCH(request, { params: Promise.resolve({ id }) })).status).toBe(200);
}
async function deleteRate(id: string) {
  const request = new NextRequest(RATE_URL, { method: "DELETE" });
  expect((await DELETE(request, { params: Promise.resolve({ id }) })).status).toBe(200);
}

async function draft(lineItems: Record<string, unknown>[], overrides: Record<string, unknown> = {}) {
  const { id } = await createInvoice({ type: "INVOICE", accountId, seriesId, currency: "EUR", lineItems, ...overrides });
  return id;
}
const desk = (taxRateId: string) =>
  ({ position: 0, description: "Desk", quantity: 3, unitPrice: 33.33, discountPercent: 10, taxRateId });

/** Desk, chair, permit and screw, saved in another order than they are printed */
async function mixedDraft(standardRate: string) {
  const reduced = await addRate(12);
  return draft([
    { position: 2, description: "Permit", quantity: 2, unitPrice: 50 },
    desk(standardRate),
    { position: 3, description: "Screw", quantity: 1, unitPrice: 0.5, taxRateId: standardRate },
    { position: 1, description: "Chair", quantity: 1, unitPrice: 200, taxRateId: reduced },
  ]);
}

async function issue(id: string) {
  const issued = await issueInvoice({ invoiceId: id });
  if ("error" in issued) throw new Error(issued.error);
  return issued;
}

/** What is stored: subtotal, VAT and total of each line and of the invoice */
async function stored(id: string) {
  const invoice = await prismadb.invoices.findUniqueOrThrow({
    where: { id },
    include: { lineItems: { orderBy: { position: "asc" } } },
  });
  return {
    status: invoice.status,
    lines: invoice.lineItems.map((li) => [
      li.taxRateSnapshot === null ? null : Number(li.taxRateSnapshot),
      li.lineSubtotal.toFixed(2), li.lineVat.toFixed(2), li.lineTotal.toFixed(2),
    ]),
    invoice: [invoice.subtotal.toFixed(2), invoice.vatTotal.toFixed(2), invoice.grandTotal.toFixed(2)],
    balanceDue: invoice.balanceDue.toFixed(2),
  };
}

/** What the last PDF was made from: rate and total of each line, the VAT per rate, and the totals */
function printed() {
  const pdf = jest.mocked(renderInvoicePdf).mock.lastCall![0];
  return {
    lines: pdf.lineItems.map((li) => [li.description, li.taxRate, li.lineTotal]),
    vat: pdf.vatBreakdown.map((b) => [b.rate, b.vat]),
    totals: [pdf.subtotal, pdf.vatTotal, pdf.grandTotal],
  };
}

const MIXED_AT_21 = {
  lines: [
    [21, "89.99", "18.90", "108.89"],
    [12, "200.00", "24.00", "224.00"],
    [null, "100.00", "0.00", "100.00"],
    [21, "0.50", "0.11", "0.61"],
  ],
  invoice: ["390.49", "43.01", "433.50"],
};
const MIXED_AT_23 = {
  lines: [
    [23, "89.99", "20.70", "110.69"],
    [12, "200.00", "24.00", "224.00"],
    [null, "100.00", "0.00", "100.00"],
    [23, "0.50", "0.12", "0.62"],
  ],
  invoice: ["390.49", "44.82", "435.31"],
};

describe("the lines of an issued invoice", () => {
  it("have the amounts of the new rate when an admin changed it after the draft was saved", async () => {
    const rate = await addRate(21);
    const id = await mixedDraft(rate);
    await changeRate(rate, 23);
    await issue(id);

    expect(await stored(id)).toEqual({ status: "ISSUED", ...MIXED_AT_23, balanceDue: "435.31" });
    const pdf = {
      lines: [["Desk", "23", "110.69"], ["Chair", "12", "224"], ["Permit", "0", "100"], ["Screw", "23", "0.62"]],
      vat: [["23", "20.82"], ["12", "24"], ["0", "0"]],
      totals: ["390.49", "44.82", "435.31"],
    };
    expect(printed()).toEqual(pdf);

    // Regenerated after yet another change of the rate: as issued
    await changeRate(rate, 25);
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });
    expect(printed()).toEqual(pdf);
    expect(await stored(id)).toMatchObject(MIXED_AT_23);
  });

  it("keep the amounts of the draft when no rate changed", async () => {
    const id = await mixedDraft(await addRate(21));
    const before = await stored(id);
    await issue(id);
    expect(await stored(id)).toEqual({ status: "ISSUED", ...MIXED_AT_21, balanceDue: "433.50" });
    expect(before.lines.map((l) => l.slice(1))).toEqual(MIXED_AT_21.lines.map((l) => l.slice(1)));
  });

  it("are not issued without VAT when their rate was deleted, until the user decides", async () => {
    const rate = await addRate(21);
    const id = await draft([desk(rate)]);
    const before = await stored(id);
    await deleteRate(rate);
    expect(await issueInvoice({ invoiceId: id })).toEqual({ error: "TAX_RATE_DELETED" });
    expect(await stored(id)).toEqual(before);

    // Saved without a rate: the user wants no VAT
    await updateInvoice(id, { lineItems: [{ ...desk(rate), taxRateId: null }] });
    await issue(id);
    expect(await stored(id)).toMatchObject({
      lines: [[null, "89.99", "0.00", "89.99"]],
      invoice: ["89.99", "0.00", "89.99"],
    });
  });

  it("are not issued in a duplicate when the rate of the original was deleted", async () => {
    const rate = await addRate(21);
    const original = await draft([desk(rate)]);
    await issue(original);
    await deleteRate(rate);
    const copy = (await duplicateInvoice(original)).id;
    expect(await issueInvoice({ invoiceId: copy })).toEqual({ error: "TAX_RATE_DELETED" });
  });

  it("have the amounts of the new rate in a duplicate, and the original keeps its own", async () => {
    const rate = await addRate(21);
    const original = await mixedDraft(rate);
    await issue(original);
    await changeRate(rate, 23);
    const copy = (await duplicateInvoice(original)).id;
    await issue(copy);
    expect(await stored(copy)).toMatchObject(MIXED_AT_23);
    expect(await stored(original)).toMatchObject(MIXED_AT_21);
  });

  // The module stores two decimals in every currency
  it.each([
    ["JPY", 999, ["999.00", "229.77", "1228.77"]],
    ["KWD", 1.234, ["1.23", "0.28", "1.51"]],
  ])("are rounded like the totals in %s", async (currency, unitPrice, amounts) => {
    const rate = await addRate(21);
    const id = await draft([{ position: 0, description: "Desk", quantity: 1, unitPrice, taxRateId: rate }], { currency });
    await changeRate(rate, 23);
    await issue(id);
    expect(await stored(id)).toMatchObject({ lines: [[23, ...amounts]], invoice: amounts });
  });

  it("add up in both of two invoices issued at the same moment", async () => {
    const rate = await addRate(21);
    const ids = [await mixedDraft(rate), await mixedDraft(rate)];
    await changeRate(rate, 23);
    await Promise.all(ids.map(issue));
    for (const id of ids) expect(await stored(id)).toMatchObject({ status: "ISSUED", ...MIXED_AT_23 });
  });
});

describe("an issue that read the draft before the rate changed", () => {
  /** Runs something while this issue waits for the exchange rate */
  const issueWhile = (id: string, meanwhile: () => Promise<unknown>) => {
    jest.mocked(fetchFxRate).mockImplementationOnce(async () => {
      await meanwhile();
      return 1 as never;
    });
    return issueInvoice({ invoiceId: id });
  };

  it("leaves the lines alone when someone else issued the invoice with the new rate", async () => {
    const rate = await addRate(21);
    const id = await mixedDraft(rate);
    const late = await issueWhile(id, async () => {
      await changeRate(rate, 23);
      await issue(id);
    });
    expect(late).toEqual({ error: "NOT_DRAFT" });
    expect(await stored(id)).toMatchObject({ status: "ISSUED", ...MIXED_AT_23 });
  });

  it("leaves the lines alone when the draft was edited", async () => {
    const rate = await addRate(21);
    const id = await draft([desk(rate)]);
    await changeRate(rate, 23);
    const late = await issueWhile(id, () => updateInvoice(id, { publicNotes: "Thank you" }));
    expect(late).toEqual({ error: "CHANGED_MEANWHILE" });
    expect(await stored(id)).toMatchObject({ status: "DRAFT", lines: [[null, "89.99", "18.90", "108.89"]] });
  });

  it("uses one rate for the lines and the totals when it changes in between", async () => {
    const rate = await addRate(21);
    const id = await mixedDraft(rate);
    expect(await issueWhile(id, () => changeRate(rate, 23))).toMatchObject({ status: "ISSUED" });
    expect(await stored(id)).toMatchObject(MIXED_AT_21);
  });
});
