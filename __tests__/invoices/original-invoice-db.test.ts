/**
 * The invoice a credit note names, on a real Postgres, with only the session, the PDF file and the storage replaced.
 * DB-backed: CI runs it in the integration job. The UBL file is tested in __tests__/lib/invoices/ubl.test.ts.
 */
const session = { id: "", role: "user" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => session) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: jest.fn(async () => 1) }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: jest.fn(async () => Buffer.from("pdf")) }));
jest.mock("@/lib/invoices/storage", () => ({ uploadInvoicePdf: jest.fn(async () => "invoices/test.pdf"), getInvoiceLogo: jest.fn() }));

import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { createInvoice } from "@/actions/invoices/create-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { getCreditableInvoices } from "@/actions/invoices/get-creditable-invoices";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { regenerateInvoicePdf } from "@/actions/invoices/regenerate-pdf";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";

const TAG = `original-invoice-${randomUUID()}`;
const CURRENCY = "ZQO";
// Set here: an undefined id in the cleanup would delete the rows of everyone
const customer = randomUUID();
const otherCustomer = randomUUID();
const users = { user: randomUUID(), other: randomUUID(), manager: randomUUID() };
const seriesId = randomUUID();

const as = (who: keyof typeof users) => Object.assign(session, { id: users[who], role: who === "manager" ? "manager" : "user" });

beforeAll(async () => {
  await prismadb.users.createMany({
    data: (["user", "other", "manager"] as const).map((who) => ({
      id: users[who], email: `${TAG}-${who}@example.com`, role: who === "manager" ? "manager" : "user", userStatus: "ACTIVE",
    })),
  });
  await prismadb.crm_Accounts.createMany({
    data: [customer, otherCustomer].map((id) => ({ id, v: 0, name: TAG, assigned_to: users.user })),
  });
  await prismadb.invoice_Series.create({ data: { id: seriesId, name: TAG, prefixTemplate: `${TAG}/{####}` } });
  await prismadb.currency.create({ data: { code: CURRENCY, name: CURRENCY, symbol: CURRENCY } });
  // The suites beside this one share the only row of settings
  jest.spyOn(prismadb.invoice_Settings, "findFirst").mockResolvedValue({ baseCurrency: CURRENCY, defaultDueDays: 14 } as never);
});

afterAll(async () => {
  const accountId = { in: [customer, otherCustomer] };
  await deleteInvoices({ accountId, originalInvoiceId: { not: null } });
  await deleteInvoices({ accountId });
  await prismadb.invoice_Series.deleteMany({ where: { id: seriesId } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(users) } } });
  await prismadb.currency.delete({ where: { code: CURRENCY } });
  await prismadb.$disconnect();
});

beforeEach(() => as("user"));

let count = 0;
/** An issued invoice of the customer, made by the user */
const stored = (data: Partial<Prisma.InvoicesUncheckedCreateInput> = {}) =>
  prismadb.invoices.create({
    data: {
      type: "INVOICE", status: "ISSUED", number: `${TAG}-${++count}`, issueDate: new Date("2026-12-01T00:00:00Z"),
      createdBy: users.user, accountId: customer, currency: CURRENCY, ...data,
    },
  });
const create = (originalInvoiceId: string | null, fields: object = {}) =>
  createInvoice({
    type: "CREDIT_NOTE", accountId: customer, seriesId, currency: CURRENCY, originalInvoiceId,
    lineItems: [{ position: 0, description: "Item", quantity: 1, unitPrice: 100, discountPercent: 0 }], ...fields,
  });
const original = async (id: string) => (await prismadb.invoices.findUniqueOrThrow({ where: { id } })).originalInvoiceId;

// Every invoice a credit note must not name, for the action and for the list of the form
const REFUSED: [string, () => Promise<{ id: string }>][] = [
  ["of another customer", () => stored({ accountId: otherCustomer })],
  ["the user cannot read", () => stored({ createdBy: users.other })],
  ["that is a draft", () => stored({ status: "DRAFT", number: null, issueDate: null })],
  ["that is cancelled", () => stored({ status: "CANCELLED" })],
  ["that is a proforma", () => stored({ type: "PROFORMA" })],
  ["that is a credit note", () => stored({ type: "CREDIT_NOTE" })],
  ["that does not exist", async () => ({ id: randomUUID() })],
];

describe("the invoice a credit note names", () => {
  it("is saved, changed and removed", async () => {
    const [first, second] = [await stored(), await stored({ status: "PAID" })];
    const { id } = await create(first.id);
    expect(await original(id)).toBe(first.id);
    await updateInvoice(id, { originalInvoiceId: second.id });
    expect(await original(id)).toBe(second.id);
    await updateInvoice(id, { publicNotes: "Sorry" });
    expect(await original(id)).toBe(second.id);
    await updateInvoice(id, { originalInvoiceId: null });
    expect(await original(id)).toBeNull();
  });

  it.each(REFUSED)("cannot be one %s", async (_, make) => {
    const { id: refused } = await make();
    await expect(create(refused)).rejects.toThrow("cannot name this invoice");
    const { id } = await create(null);
    await expect(updateInvoice(id, { originalInvoiceId: refused })).rejects.toThrow("cannot name this invoice");
    expect(await original(id)).toBeNull();
    expect((await getCreditableInvoices(customer)).map((i) => i.id)).not.toContain(refused);
  });

  it("cannot be the credit note itself", async () => {
    const { id } = await create(null);
    await expect(updateInvoice(id, { originalInvoiceId: id })).rejects.toThrow("cannot name this invoice");
  });

  it.each(["INVOICE", "PROFORMA"])("is only for credit notes, not for a new %s", async (type) => {
    await expect(create((await stored()).id, { type })).rejects.toThrow("cannot name this invoice");
  });

  it("goes when the type or the customer changes, unless a fitting one comes with it", async () => {
    const invoice = await stored();
    const typeChanged = await create(invoice.id);
    await updateInvoice(typeChanged.id, { type: "INVOICE" });
    expect(await prismadb.invoices.findUniqueOrThrow({ where: { id: typeChanged.id } })).toMatchObject({ type: "INVOICE", originalInvoiceId: null });
    await expect(updateInvoice(typeChanged.id, { originalInvoiceId: invoice.id })).rejects.toThrow("cannot name this invoice");
    await updateInvoice(typeChanged.id, { type: "CREDIT_NOTE", originalInvoiceId: invoice.id });
    expect(await original(typeChanged.id)).toBe(invoice.id);

    const customerChanged = await create(invoice.id);
    await expect(updateInvoice(customerChanged.id, { accountId: otherCustomer, originalInvoiceId: invoice.id })).rejects.toThrow("cannot name this invoice");
    await updateInvoice(customerChanged.id, { accountId: otherCustomer });
    expect(await original(customerChanged.id)).toBeNull();
  });

  it("does not keep the user from saving when a manager chose one he cannot read", async () => {
    const hidden = await stored({ createdBy: users.other });
    const { id } = await create(null);
    as("manager");
    await updateInvoice(id, { originalInvoiceId: hidden.id });
    as("user");
    await updateInvoice(id, { publicNotes: "Sorry", accountId: customer, type: "CREDIT_NOTE", originalInvoiceId: hidden.id });
    expect(await prismadb.invoices.findUniqueOrThrow({ where: { id } })).toMatchObject({ publicNotes: "Sorry", originalInvoiceId: hidden.id });
  });

  it("is printed on the PDF, also on a new one", async () => {
    const invoice = await stored();
    const { id } = await create(invoice.id);
    await issueInvoice({ invoiceId: id });
    expect(renderInvoicePdf).toHaveBeenLastCalledWith(expect.objectContaining({ originalInvoiceNumber: invoice.number }));
    jest.mocked(renderInvoicePdf).mockClear();
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });
    expect(renderInvoicePdf).toHaveBeenLastCalledWith(expect.objectContaining({ originalInvoiceNumber: invoice.number }));
  });
});

it("offers the issued invoices of the customer, the newest first", async () => {
  await deleteInvoices({ accountId: otherCustomer });
  const old = await stored({ accountId: otherCustomer, issueDate: new Date("2026-01-31T00:00:00Z"), status: "OVERDUE" });
  const recent = await stored({ accountId: otherCustomer });
  const foreign = await stored({ accountId: otherCustomer, createdBy: users.other, issueDate: new Date("2025-01-01T00:00:00Z") });
  expect(await getCreditableInvoices(otherCustomer)).toEqual([
    { id: recent.id, number: recent.number, issueDate: "2026-12-01" },
    { id: old.id, number: old.number, issueDate: "2026-01-31" },
  ]);
  as("manager");
  expect((await getCreditableInvoices(otherCustomer)).map((i) => i.id)).toEqual([recent.id, old.id, foreign.id]);
});

describe("a duplicate", () => {
  it("of a credit note names the same invoice, not the credit note", async () => {
    const invoice = await stored();
    const copy = await duplicateInvoice((await create(invoice.id)).id);
    expect(copy).toMatchObject({ type: "CREDIT_NOTE", originalInvoiceId: invoice.id });
    expect(await duplicateInvoice((await create(null)).id)).toMatchObject({ originalInvoiceId: null });
  });

  it("of anything else names none, also when an older version stored one", async () => {
    const invoice = await stored();
    expect(await duplicateInvoice(invoice.id)).toMatchObject({ originalInvoiceId: null });
    const olderCopy = await stored({ originalInvoiceId: invoice.id });
    expect(await duplicateInvoice(olderCopy.id)).toMatchObject({ originalInvoiceId: null });
    const olderCreditNote = await stored({ type: "CREDIT_NOTE", originalInvoiceId: (await stored({ type: "CREDIT_NOTE" })).id });
    expect(await duplicateInvoice(olderCreditNote.id)).toMatchObject({ originalInvoiceId: null });
  });
});
