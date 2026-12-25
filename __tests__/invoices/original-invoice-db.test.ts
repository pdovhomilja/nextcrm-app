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
import { createInvoice as createAction } from "@/actions/invoices/create-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { getCreditableInvoices } from "@/actions/invoices/get-creditable-invoices";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { regenerateInvoicePdf } from "@/actions/invoices/regenerate-pdf";
import { updateInvoice as updateAction } from "@/actions/invoices/update-invoice";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";
import { saved } from "./saved-invoice";

const TAG = `original-invoice-${randomUUID()}`;
const CURRENCY = "ZQO";
// Set here: an undefined id in the cleanup would delete the rows of everyone
const customer = randomUUID();
const otherCustomer = randomUUID();
const users = { user: randomUUID(), other: randomUUID(), manager: randomUUID() };
const seriesId = randomUUID();
const creditSeriesId = randomUUID();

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
  await prismadb.invoice_Series.createMany({
    data: [
      { id: seriesId, name: TAG, prefixTemplate: `${TAG}/{####}` },
      { id: creditSeriesId, name: `${TAG}-credit`, prefixTemplate: `${TAG}/CN{####}` },
    ],
  });
  await prismadb.currency.create({ data: { code: CURRENCY, name: CURRENCY, symbol: CURRENCY } });
  // The suites beside this one share the only row of settings
  jest.spyOn(prismadb.invoice_Settings, "findFirst").mockResolvedValue({ baseCurrency: CURRENCY, defaultDueDays: 14 } as never);
});

afterAll(async () => {
  const accountId = { in: [customer, otherCustomer] };
  await deleteInvoices({ accountId, originalInvoiceId: { not: null } });
  await deleteInvoices({ accountId });
  await prismadb.invoice_Series.deleteMany({ where: { id: { in: [seriesId, creditSeriesId] } } });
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
const REFUSAL = { error: "ORIGINAL_NOT_AVAILABLE" };
const draft = (originalInvoiceId: string | null, fields: object = {}) => ({
  type: "CREDIT_NOTE", accountId: customer, seriesId, currency: CURRENCY, originalInvoiceId,
  lineItems: [{ position: 0, description: "Item", quantity: 1, unitPrice: 100, discountPercent: 0 }], ...fields,
});
const create = async (...args: Parameters<typeof draft>) => saved(await createAction(draft(...args)));
const updateInvoice = async (...args: Parameters<typeof updateAction>) => saved(await updateAction(...args));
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
    expect(await createAction(draft(refused))).toEqual(REFUSAL);
    const { id } = await create(null);
    expect(await updateAction(id, { originalInvoiceId: refused })).toEqual(REFUSAL);
    expect(await original(id)).toBeNull();
    expect((await getCreditableInvoices(customer)).map((i) => i.id)).not.toContain(refused);
  });

  it("cannot be the credit note itself", async () => {
    const { id } = await create(null);
    expect(await updateAction(id, { originalInvoiceId: id })).toEqual(REFUSAL);
  });

  it.each(["INVOICE", "PROFORMA"])("is only for credit notes, not for a new %s", async (type) => {
    expect(await createAction(draft((await stored()).id, { type }))).toEqual(REFUSAL);
  });

  it("goes when the type or the customer changes, unless a fitting one comes with it", async () => {
    const invoice = await stored();
    const typeChanged = await create(invoice.id);
    await updateInvoice(typeChanged.id, { type: "INVOICE" });
    expect(await prismadb.invoices.findUniqueOrThrow({ where: { id: typeChanged.id } })).toMatchObject({ type: "INVOICE", originalInvoiceId: null });
    expect(await updateAction(typeChanged.id, { originalInvoiceId: invoice.id })).toEqual(REFUSAL);
    await updateInvoice(typeChanged.id, { type: "CREDIT_NOTE", originalInvoiceId: invoice.id });
    expect(await original(typeChanged.id)).toBe(invoice.id);

    const customerChanged = await create(invoice.id);
    expect(await updateAction(customerChanged.id, { accountId: otherCustomer, originalInvoiceId: invoice.id })).toEqual(REFUSAL);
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

describe("the number series of a draft", () => {
  const seriesOf = async (id: string) => (await prismadb.invoices.findUniqueOrThrow({ where: { id } })).seriesId;

  it("can be changed with the type, and gives the number", async () => {
    const { id } = await create(null, { type: "INVOICE" });
    await updateInvoice(id, { ...draft(null), seriesId: creditSeriesId });
    await issueInvoice({ invoiceId: id });
    expect(await prismadb.invoices.findUniqueOrThrow({ where: { id } })).toMatchObject({ type: "CREDIT_NOTE", seriesId: creditSeriesId, number: `${TAG}/CN0001` });

    expect(await updateAction(id, { seriesId })).toEqual({ error: "NOT_DRAFT" });
    expect(await seriesOf(id)).toBe(creditSeriesId);
  });

  it("stays when it is not sent, is taken out, and does not stop saving after it was switched off", async () => {
    const { id } = await create(null, { seriesId: creditSeriesId });
    await prismadb.invoice_Series.update({ where: { id: creditSeriesId }, data: { active: false } });
    await updateInvoice(id, { publicNotes: "Hello" });
    expect(await seriesOf(id)).toBe(creditSeriesId);
    await updateInvoice(id, { publicNotes: "Hi", seriesId: creditSeriesId });
    expect(await seriesOf(id)).toBe(creditSeriesId);
    await updateInvoice(id, { seriesId: null });
    expect(await seriesOf(id)).toBeNull();
    await prismadb.invoice_Series.update({ where: { id: creditSeriesId }, data: { active: true } });
  });
});
