/**
 * Integration tests for invoice lifecycle (server actions).
 *
 * These tests mock auth and external services (FX, PDF, storage) so the
 * actions can be exercised against a real (or test) database via Prisma.
 *
 * If the database is unreachable or the Prisma adapter-pg setup doesn't
 * work in the Jest context, the tests will fail at setup — see the report.
 */

/* ------------------------------------------------------------------
 * Mocks — must be declared before any import that triggers them
 * ------------------------------------------------------------------ */

/**
 * We need a real user ID (UUID) because the invoices table has a foreign-key
 * or UUID-typed `createdBy` column. We'll look up or create a user in
 * beforeAll and patch the mock, but for the initial mock declaration we
 * use a placeholder that will be overwritten.
 */
const TEST_USER_ID_PLACEHOLDER = "00000000-0000-4000-a000-000000000001";

const mockGetUser = jest.fn().mockResolvedValue({
  id: TEST_USER_ID_PLACEHOLDER,
  role: "admin",
  name: "Test User",
  email: "test@example.com",
  userLanguage: "en",
});

// Shared mutable session user — beforeAll swaps in a real DB user id so
// requireAuthenticated() (getSession -> users.findUnique) resolves it.
const mockSessionUser = {
  id: TEST_USER_ID_PLACEHOLDER,
  name: "Test User",
  email: "test@example.com",
};

jest.mock("@/actions/get-user", () => ({
  getUser: (...args: unknown[]) => mockGetUser(...args),
}));

jest.mock("@/lib/auth-server", () => ({
  getSession: jest.fn(async () => ({ user: mockSessionUser })),
}));

jest.mock("@/lib/invoices/fx", () => ({
  fetchFxRate: jest.fn().mockResolvedValue(
    // Return a Decimal-like object; the action calls `.toString()` on it
    { toString: () => "1", toNumber: () => 1 }
  ),
}));

jest.mock("@/lib/invoices/pdf/render", () => ({
  renderInvoicePdf: jest.fn().mockResolvedValue(Buffer.from("fake-pdf")),
}));

jest.mock("@/lib/invoices/storage", () => ({
  getInvoiceLogo: jest.fn(), uploadInvoicePdf: jest.fn().mockResolvedValue("invoices/test/fake.pdf"),
  getInvoicePdfStream: jest.fn(async () => [new Uint8Array([1])]),
}));

jest.mock("@/emails/InvoiceEmail", () => ({ InvoiceEmail: () => null }));
jest.mock("@react-email/render", () => ({ render: async () => "" }));
jest.mock("@/lib/resend", () => ({
  __esModule: true,
  default: async () => ({ emails: { send: async () => ({ data: { id: "mail" }, error: null }) } }),
}));

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

/* ------------------------------------------------------------------
 * Imports
 * ------------------------------------------------------------------ */

import { NextRequest } from "next/server";
import { DELETE, PATCH } from "@/app/api/admin/invoices/series/[id]/route";
import { sendInvoiceEmail } from "@/actions/invoices/send-invoice-email";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { cancelInvoice } from "@/actions/invoices/cancel-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { addPayment } from "@/actions/invoices/add-payment";
import { regenerateInvoicePdf } from "@/actions/invoices/regenerate-pdf";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { uploadInvoicePdf } from "@/lib/invoices/storage";
import { fetchFxRate } from "@/lib/invoices/fx";
import { isOverdue } from "@/lib/invoices/overdue";
import { daysPastDue, reminderDayDue } from "@/lib/invoices/reminder-schedule";
import { prismadb } from "@/lib/prisma";
import { deleteInvoices } from "./delete-invoices";
import { createInvoice } from "./saved-invoice";

/* ------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------ */

/** IDs populated in beforeAll */
let testAccountId: string;
let testTaxRateId: string | undefined;
let testSeriesId: string | undefined;

/** Track invoices created so we can clean up */
const createdInvoiceIds: string[] = [];

/** Shorthand to build a minimal create-invoice payload */
function draftPayload(
  overrides: Record<string, unknown> = {},
  lineOverrides: Record<string, unknown> = {}
) {
  return {
    accountId: testAccountId,
    currency: "USD",
    type: "INVOICE",
    lineItems: [
      {
        position: 0,
        description: "Test item",
        quantity: 1,
        unitPrice: 100,
        discountPercent: 0,
        ...(testTaxRateId ? { taxRateId: testTaxRateId } : {}),
        ...lineOverrides,
      },
    ],
    ...overrides,
  };
}

/* ------------------------------------------------------------------
 * Setup / Teardown
 * ------------------------------------------------------------------ */

beforeAll(async () => {
  // Use a real user for the mocks — requireAuthenticated() looks the session
  // user up in the DB, so the id must exist. Its own one: a user borrowed from
  // another suite may be deleted by it meanwhile.
  const existingUser = await prismadb.users.upsert({
    where: { email: "lifecycle-test@example.com" },
    update: {},
    create: { email: "lifecycle-test@example.com", role: "admin" },
  });
  mockSessionUser.id = existingUser.id;
  mockGetUser.mockResolvedValue({
    id: existingUser.id,
    role: "admin",
    name: existingUser.name ?? "Test User",
    email: existingUser.email ?? "test@example.com",
    userLanguage: "en",
  });

  // Own account, never another suite's: the DB suites run in parallel on one
  // database, and invoices on their fixture accounts block their cleanup.
  const account = await prismadb.crm_Accounts.create({
    data: { v: 0, name: "Lifecycle Test Account", status: "Active" },
  });
  testAccountId = account.id;

  // Find an active tax rate (may not exist in test DB)
  const taxRate = await prismadb.invoice_TaxRates.findFirst({
    where: { active: true },
  });
  testTaxRateId = taxRate?.id;

  // Own series, never another suite's: that suite may delete it meanwhile
  const series = await prismadb.invoice_Series.create({
    data: {
      name: "Test Series",
      prefixTemplate: "INV-{YYYY}-{####}",
      resetPolicy: "YEARLY",
    },
  });
  testSeriesId = series.id;

  const settings = await prismadb.invoice_Settings.findFirst();
  if (settings) {
    await prismadb.invoice_Settings.update({ where: { id: settings.id }, data: { defaultSeriesId: series.id } });
  } else {
    // Find a base currency
    let currency = await prismadb.currency.findFirst({
      where: { isEnabled: true },
    });
    if (!currency) {
      currency = await prismadb.currency.create({
        data: { code: "USD", name: "US Dollar", symbol: "$", isEnabled: true },
      });
    }
    await prismadb.invoice_Settings.create({
      data: {
        baseCurrency: currency.code,
        defaultSeriesId: series.id,
        defaultDueDays: 14,
      },
    });
  }
});

afterAll(async () => {
  // Clean up test invoices (payments + line items cascade in schema)
  if (createdInvoiceIds.length > 0) {
    // Delete payments first
    await prismadb.invoice_Payments.deleteMany({
      where: { invoiceId: { in: createdInvoiceIds } },
    });
    // Delete activity
    await prismadb.invoice_Activity.deleteMany({
      where: { invoiceId: { in: createdInvoiceIds } },
    });
    // Delete line items
    await prismadb.invoice_LineItems.deleteMany({
      where: { invoiceId: { in: createdInvoiceIds } },
    });
    // Delete invoices
    await prismadb.invoices.deleteMany({
      where: { id: { in: createdInvoiceIds } },
    });
  }
  await prismadb.crm_Accounts.delete({ where: { id: testAccountId } });
  await prismadb.$disconnect();
});

/* ------------------------------------------------------------------
 * Tests
 * ------------------------------------------------------------------ */

describe("Invoice lifecycle", () => {
  it("creates a draft invoice", async () => {
    const invoice = await createInvoice(draftPayload());
    createdInvoiceIds.push(invoice.id);

    expect(invoice.status).toBe("DRAFT");
    expect(invoice.number).toBeNull();
    expect(Number(invoice.grandTotal)).toBeGreaterThan(0);
  });

  it("issues a draft and assigns a number", async () => {
    const draft = await createInvoice(
      draftPayload({}, { quantity: 2, unitPrice: 100 })
    );
    createdInvoiceIds.push(draft.id);

    const issued = await issueInvoice({ invoiceId: draft.id });
    if ("error" in issued) throw new Error(issued.error);
    expect(issued.status).toBe("ISSUED");
    expect(issued.number).toBeTruthy();
    expect(typeof issued.number).toBe("string");

    // Verify billing snapshot and FX rate were captured
    const fresh = await prismadb.invoices.findUniqueOrThrow({
      where: { id: draft.id },
    });
    expect(fresh.billingSnapshot).toBeTruthy();
    expect(fresh.fxRateToBase).toBeTruthy();
  });

  it("dates an invoice issued just after midnight in Prague with the Prague day", async () => {
    const draft = await createInvoice(draftPayload());
    createdInvoiceIds.push(draft.id);
    const settings = await prismadb.invoice_Settings.findFirstOrThrow();
    const defaultDueDays = settings.defaultDueDays;
    await prismadb.invoice_Settings.update({ where: { id: settings.id }, data: { defaultDueDays: 14 } });
    // 2 March, 00:30 in Prague; still 1 March in UTC. Only Date is faked: the DB driver needs real timers.
    jest.useFakeTimers({
      now: new Date("2026-03-01T23:30:00Z"),
      doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout", "setInterval",
        "clearInterval", "queueMicrotask", "hrtime", "performance"],
    });
    jest.mocked(renderInvoicePdf).mockClear();
    try {
      const issued = await issueInvoice({ invoiceId: draft.id });
      if ("error" in issued) throw new Error(issued.error);

      expect(new Date(issued.issueDate!).toISOString()).toBe("2026-03-02T00:00:00.000Z");
      expect(new Date(issued.taxableSupplyDate!).toISOString()).toBe("2026-03-02T00:00:00.000Z");
      expect(new Date(issued.dueDate!).toISOString()).toBe("2026-03-16T00:00:00.000Z");
      expect(jest.mocked(renderInvoicePdf).mock.calls[0][0]).toMatchObject({
        issueDate: "2026-03-02",
        taxableSupplyDate: "2026-03-02",
        dueDate: "2026-03-16",
      });
    } finally {
      jest.useRealTimers();
      await prismadb.invoice_Settings.update({ where: { id: settings.id }, data: { defaultDueDays } });
    }
  });

  it("leaves the draft untouched when the exchange rate is unavailable", async () => {
    const draft = await createInvoice(draftPayload());
    createdInvoiceIds.push(draft.id);
    const read = () =>
      prismadb.invoices.findUniqueOrThrow({
        where: { id: draft.id },
        include: { lineItems: true, activity: true },
      });
    const before = await read();

    jest.mocked(fetchFxRate).mockRejectedValueOnce(new Error("FX fetch failed: 503"));
    const result = await issueInvoice({ invoiceId: draft.id });

    expect(result).toEqual({
      error: "FX_RATE_UNAVAILABLE",
      from: "USD",
      to: expect.stringMatching(/^[A-Z]{3}$/),
    });
    expect(await read()).toEqual(before);
    expect(before.status).toBe("DRAFT");

    // The same draft can be issued once the rate is back
    expect(await issueInvoice({ invoiceId: draft.id })).toMatchObject({ status: "ISSUED" });
  });

  it("adds payments and transitions through PARTIALLY_PAID to PAID", async () => {
    const draft = await createInvoice(
      draftPayload({}, { quantity: 1, unitPrice: 100 })
    );
    createdInvoiceIds.push(draft.id);

    await issueInvoice({ invoiceId: draft.id });

    // Partial payment
    await addPayment({
      invoiceId: draft.id,
      amount: 50,
      paidAt: new Date(),
      method: "Bank",
    });
    let inv = await prismadb.invoices.findUniqueOrThrow({
      where: { id: draft.id },
    });
    expect(inv.status).toBe("PARTIALLY_PAID");

    // Remaining payment
    const remaining = Number(inv.balanceDue);
    expect(remaining).toBeGreaterThan(0);

    await addPayment({
      invoiceId: draft.id,
      amount: remaining,
      paidAt: new Date(),
      method: "Bank",
    });
    inv = await prismadb.invoices.findUniqueOrThrow({
      where: { id: draft.id },
    });
    expect(inv.status).toBe("PAID");
  });

  it("cancels a draft invoice", async () => {
    const draft = await createInvoice(draftPayload());
    createdInvoiceIds.push(draft.id);

    await cancelInvoice(draft.id);

    const inv = await prismadb.invoices.findUniqueOrThrow({
      where: { id: draft.id },
    });
    expect(inv.status).toBe("CANCELLED");
  });

  it("duplicates an invoice as a new draft", async () => {
    const draft = await createInvoice(
      draftPayload({}, { description: "Clone me", unitPrice: 75 })
    );
    createdInvoiceIds.push(draft.id);

    const dup = await duplicateInvoice(draft.id);
    createdInvoiceIds.push(dup.id);

    expect(dup.status).toBe("DRAFT");
    expect(dup.id).not.toBe(draft.id);
    expect(dup.originalInvoiceId).toBeNull();
  });

  describe("the due date and variable symbol of a duplicate", () => {
    let settingsId: string;
    let defaultDueDays: number;
    beforeAll(async () => {
      ({ id: settingsId, defaultDueDays } = await prismadb.invoice_Settings.findFirstOrThrow());
      await prismadb.invoice_Settings.update({ where: { id: settingsId }, data: { defaultDueDays: 14 } });
    });
    afterEach(() => {
      jest.useRealTimers();
    });
    afterAll(async () => {
      await prismadb.invoice_Settings.update({ where: { id: settingsId }, data: { defaultDueDays } });
    });

    // Only Date is faked: the DB driver needs real timers
    const clock = (now: string) =>
      jest.useFakeTimers({
        now: new Date(now),
        doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout", "setInterval",
          "clearInterval", "queueMicrotask", "hrtime", "performance"],
      });
    async function draft(overrides: Record<string, unknown> = {}) {
      const invoice = await createInvoice(draftPayload({ seriesId: testSeriesId, ...overrides }));
      createdInvoiceIds.push(invoice.id);
      return invoice.id;
    }
    async function issue(id: string, input: Record<string, unknown> = {}) {
      const issued = await issueInvoice({ invoiceId: id, ...input });
      if ("error" in issued) throw new Error(issued.error);
      return issued;
    }
    const day = (date: Date | null) => date && new Date(date).toISOString();

    /** Issued on 1 November, due on 15 November, and duplicated on 23 December at 10:00 in Prague */
    async function duplicateOfOldInvoice() {
      clock("2026-11-01T09:00:00Z");
      const source = await draft({ dueDate: "2026-11-15T00:00:00.000Z", variableSymbol: "20260001" });
      await issue(source);
      clock("2026-12-23T09:00:00Z");
      const dup = await duplicateInvoice(source);
      createdInvoiceIds.push(dup.id);
      return { source, dup };
    }

    it("starts without them, and leaves the original as it is", async () => {
      const { source, dup } = await duplicateOfOldInvoice();

      expect(dup).toMatchObject({ status: "DRAFT", dueDate: null, variableSymbol: null });
      const original = await prismadb.invoices.findUniqueOrThrow({ where: { id: source } });
      expect(day(original.dueDate)).toBe("2026-11-15T00:00:00.000Z");
      expect(original).toMatchObject({ status: "ISSUED", variableSymbol: "20260001" });
    });

    it("is due 14 days after its own issue, not overdue, and gets no reminder", async () => {
      const { dup } = await duplicateOfOldInvoice();
      jest.mocked(renderInvoicePdf).mockClear();
      const issued = await issue(dup.id);

      // 23 December + 14 days: 8 days to the 31st, and 6 more
      expect(day(issued.dueDate)).toBe("2027-01-06T00:00:00.000Z");
      const now = new Date();
      expect(isOverdue({ ...issued, creditNotes: [] }, now)).toBe(false);
      expect(daysPastDue(new Date(issued.dueDate!), now)).toBe(-14);
      expect(reminderDayDue([7, 35], daysPastDue(new Date(issued.dueDate!), now), null)).toBeNull();
      const pdf = jest.mocked(renderInvoicePdf).mock.calls[0][0];
      expect(pdf).toMatchObject({ issueDate: "2026-12-23", dueDate: "2027-01-06" });
      expect(pdf.payment!.variableSymbol).toBeUndefined();
    });

    it("does not keep an old date that is still ahead either", async () => {
      clock("2026-12-23T09:00:00Z");
      const source = await draft({ dueDate: "2026-12-28T00:00:00.000Z" });
      await issue(source);
      const dup = await duplicateInvoice(source);
      createdInvoiceIds.push(dup.id);
      expect(dup.dueDate).toBeNull();
      expect(day((await issue(dup.id)).dueDate)).toBe("2027-01-06T00:00:00.000Z");
    });

    it("counts the 14 days from the day in Prague", async () => {
      const { dup } = await duplicateOfOldInvoice();
      // 24 December, 00:30 in Prague; still 23 December in UTC
      clock("2026-12-23T23:30:00Z");
      expect(day((await issue(dup.id)).dueDate)).toBe("2027-01-07T00:00:00.000Z");
    });

    it("keeps what the user enters in the duplicate, also the old date", async () => {
      const { dup } = await duplicateOfOldInvoice();
      await updateInvoice(dup.id, { dueDate: "2026-11-15T00:00:00.000Z", variableSymbol: "20260001" });
      const issued = await issue(dup.id);
      expect(day(issued.dueDate)).toBe("2026-11-15T00:00:00.000Z");
      expect(issued.variableSymbol).toBe("20260001");
    });

    it("still gets the default date after an edit of something else", async () => {
      const { dup } = await duplicateOfOldInvoice();
      await updateInvoice(dup.id, { publicNotes: "Corrected address" });
      expect(day((await issue(dup.id)).dueDate)).toBe("2027-01-06T00:00:00.000Z");
    });

    it("takes a due date given when issuing", async () => {
      const { dup } = await duplicateOfOldInvoice();
      const issued = await issue(dup.id, { dueDate: "2027-02-01T00:00:00.000Z" });
      expect(day(issued.dueDate)).toBe("2027-02-01T00:00:00.000Z");
    });

    it("changes nothing for a draft that is not a duplicate", async () => {
      clock("2026-12-23T09:00:00Z");
      const id = await draft({ dueDate: "2026-11-15T00:00:00.000Z", variableSymbol: "20260001" });
      const issued = await issue(id);
      expect(day(issued.dueDate)).toBe("2026-11-15T00:00:00.000Z");
      expect(issued.variableSymbol).toBe("20260001");
    });

    it("does the same for a duplicated credit note", async () => {
      clock("2026-11-01T09:00:00Z");
      const source = await draft({
        type: "CREDIT_NOTE", dueDate: "2026-11-15T00:00:00.000Z", variableSymbol: "20260001",
      });
      clock("2026-12-23T09:00:00Z");
      const dup = await duplicateInvoice(source);
      createdInvoiceIds.push(dup.id);
      const issued = await issue(dup.id);
      expect(issued).toMatchObject({ type: "CREDIT_NOTE", variableSymbol: null });
      expect(day(issued.dueDate)).toBe("2027-01-06T00:00:00.000Z");
    });
  });

  it("prevents editing an issued invoice", async () => {
    const draft = await createInvoice(draftPayload());
    createdInvoiceIds.push(draft.id);

    await issueInvoice({ invoiceId: draft.id });

    expect(await updateInvoice(draft.id, { publicNotes: "Should fail" })).toEqual({ error: "NOT_DRAFT" });
    expect(await issueInvoice({ invoiceId: draft.id })).toEqual({ error: "NOT_DRAFT" });
    expect(await cancelInvoice(draft.id)).toEqual({ error: "NOT_DRAFT" });

    // Someone who may not see the invoice does not learn its status
    mockGetUser.mockResolvedValueOnce({ id: TEST_USER_ID_PLACEHOLDER, role: "user" });
    await expect(updateInvoice(draft.id, { publicNotes: "Should fail" })).rejects.toThrow("Cannot edit");
    mockGetUser.mockResolvedValueOnce({ id: TEST_USER_ID_PLACEHOLDER, role: "user" });
    await expect(issueInvoice({ invoiceId: draft.id })).rejects.toThrow("Cannot issue");
    mockGetUser.mockResolvedValueOnce({ id: TEST_USER_ID_PLACEHOLDER, role: "user" });
    await expect(cancelInvoice(draft.id)).rejects.toThrow("Cannot cancel");
  });
});

describe("two people working on the same draft", () => {
  const read = (id: string) =>
    prismadb.invoices.findUniqueOrThrow({
      where: { id },
      include: { lineItems: true, activity: { orderBy: { createdAt: "asc" } }, series: { select: { counter: true } } },
    });

  async function newDraft() {
    const invoice = await createInvoice(draftPayload({ seriesId: testSeriesId }));
    createdInvoiceIds.push(invoice.id);
    return invoice.id;
  }
  const counter = async () =>
    (await prismadb.invoice_Series.findUniqueOrThrow({ where: { id: testSeriesId } })).counter;

  it("issues it once when both click Issue at the same time", async () => {
    const id = await newDraft();
    const before = await counter();

    let arrived = 0;
    let release = () => {};
    const both = new Promise<void>((resolve) => (release = resolve));
    const rateTogether = async () => {
      if (++arrived === 2) release();
      await both;
      return { toString: () => "1" } as never;
    };
    jest.mocked(fetchFxRate).mockImplementationOnce(rateTogether).mockImplementationOnce(rateTogether);
    const results = await Promise.all([issueInvoice({ invoiceId: id }), issueInvoice({ invoiceId: id })]);

    expect(results.filter((r) => "error" in r)).toEqual([{ error: "NOT_DRAFT" }]);
    const winner = results.find((r) => !("error" in r));
    const after = await read(id);
    expect(winner).toMatchObject({ number: after.number });
    expect(after.activity.filter((a) => a.action === "ISSUED")).toHaveLength(1);
    expect(await counter()).toBe(before + 1);
  });

  it("keeps the number and the payments when a second Issue is still waiting for the exchange rate", async () => {
    const id = await newDraft();
    let paid: Awaited<ReturnType<typeof read>> | undefined;
    jest.mocked(fetchFxRate).mockImplementationOnce(async () => {
      await issueInvoice({ invoiceId: id });
      await addPayment({ invoiceId: id, amount: 10, paidAt: new Date(), method: "Bank" });
      paid = await read(id);
      return { toString: () => "1" } as never;
    });

    expect(await issueInvoice({ invoiceId: id })).toEqual({ error: "NOT_DRAFT" });
    expect(paid?.status).toBe("PARTIALLY_PAID");
    expect(await read(id)).toEqual(paid);
  });

  // The other person issues the invoice right after the action has read it as a draft
  async function issuedMeanwhile(id: string, action: () => Promise<unknown>) {
    const findInvoice = prismadb.invoices.findUniqueOrThrow.bind(prismadb.invoices);
    let issued: Awaited<ReturnType<typeof read>> | undefined;
    const spy = jest.spyOn(prismadb.invoices, "findUniqueOrThrow").mockImplementationOnce((async (args: never) => {
      const row = await findInvoice(args);
      await issueInvoice({ invoiceId: id });
      issued = await read(id);
      return row;
    }) as never);
    const result = await action().catch((e: Error) => e);
    spy.mockRestore();
    expect(issued?.status).toBe("ISSUED");
    expect(await read(id)).toEqual(issued);
    return result;
  }

  it("does not edit or cancel an invoice that was just issued", async () => {
    const notes = await newDraft();
    expect(await issuedMeanwhile(notes, () => updateInvoice(notes, { publicNotes: "late" }))).toEqual({ error: "NOT_DRAFT" });

    const lines = await newDraft();
    const payload = { lineItems: [{ position: 0, description: "late", quantity: 9, unitPrice: 9 }], pdfLanguage: "cz" };
    expect(await issuedMeanwhile(lines, () => updateInvoice(lines, payload))).toEqual({ error: "NOT_DRAFT" });

    const cancelled = await newDraft();
    expect(await issuedMeanwhile(cancelled, () => cancelInvoice(cancelled))).toEqual({ error: "NOT_DRAFT" });
  });

  it("does not issue a draft that was edited while the exchange rate was loading", async () => {
    const id = await newDraft();
    const before = await counter();
    jest.mocked(fetchFxRate).mockImplementationOnce(async () => {
      await updateInvoice(id, { publicNotes: "edited meanwhile" });
      return { toString: () => "1" } as never;
    });

    // Returned, not thrown: the page can say what happened in the user's language
    expect(await issueInvoice({ invoiceId: id })).toEqual({ error: "CHANGED_MEANWHILE" });
    const draft = await read(id);
    expect(draft).toMatchObject({ status: "DRAFT", number: null, publicNotes: "edited meanwhile", billingSnapshot: null });
    expect(draft.lineItems[0].taxRateSnapshot).toBeNull();
    expect(await counter()).toBe(before);

    expect(await issueInvoice({ invoiceId: id })).toMatchObject({ status: "ISSUED", publicNotes: "edited meanwhile" });
  });
});

describe("Invoice PDF", () => {
  let czechAccountId: string;

  beforeAll(async () => {
    czechAccountId = (
      await prismadb.crm_Accounts.create({
        data: { v: 0, name: "Lifecycle Czech Account", status: "Active", billing_country: "Česko" },
      })
    ).id;
  });

  afterAll(async () => {
    await deleteInvoices({ accountId: czechAccountId });
    await prismadb.crm_Accounts.delete({ where: { id: czechAccountId } });
  });

  const read = (id: string) =>
    prismadb.invoices.findUniqueOrThrow({
      where: { id },
      include: { activity: { orderBy: { createdAt: "asc" } } },
    });

  async function draft(overrides: Record<string, unknown> = {}) {
    const invoice = await createInvoice(draftPayload({ accountId: czechAccountId, ...overrides }));
    createdInvoiceIds.push(invoice.id);
    return invoice.id;
  }

  async function issue(id: string, key = "invoices/first.pdf") {
    jest.mocked(uploadInvoicePdf).mockResolvedValueOnce(key);
    expect(await issueInvoice({ invoiceId: id })).toMatchObject({ status: "ISSUED" });
  }

  const printedLanguage = () => jest.mocked(renderInvoicePdf).mock.lastCall?.[0].locale;

  it("is printed in the chosen language, whatever the country and the user's language", async () => {
    const id = await draft({ pdfLanguage: "en" });
    await issue(id);
    expect(printedLanguage()).toBe("en");
    expect((await read(id)).pdfLanguage).toBe("en");
  });

  it("is printed in the language of the customer's country when none was chosen, and keeps it", async () => {
    const id = await draft();
    expect((await read(id)).pdfLanguage).toBeNull();
    await issue(id);
    expect(printedLanguage()).toBe("cz"); // the user's language is English

    // Moving the customer abroad does not change the language of an issued invoice
    await prismadb.crm_Accounts.update({ where: { id: czechAccountId }, data: { billing_country: "Austria" } });
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });
    await prismadb.crm_Accounts.update({ where: { id: czechAccountId }, data: { billing_country: "Česko" } });
    expect(printedLanguage()).toBe("cz");
  });

  it("takes a language only from those that have PDF texts", async () => {
    await expect(createInvoice(draftPayload({ pdfLanguage: "de" }))).rejects.toThrow();
  });

  it("changes the language of a draft only when the edit sends one", async () => {
    const id = await draft({ pdfLanguage: "en" });
    await updateInvoice(id, { publicNotes: "note" });
    expect((await read(id)).pdfLanguage).toBe("en");
    await updateInvoice(id, { pdfLanguage: "cz" });
    expect((await read(id)).pdfLanguage).toBe("cz");
  });

  it("keeps a picked language in a duplicate, also when it is the one of the country", async () => {
    const copies = [];
    for (const pdfLanguage of ["en", "cz", null]) {
      const id = await draft({ pdfLanguage });
      await issue(id);
      copies.push(await duplicateInvoice(id));
    }
    createdInvoiceIds.push(...copies.map((c) => c.id));
    expect(copies.map((c) => c.pdfLanguage)).toEqual(["en", "cz", null]);
  });

  it("stays English when an invoice from before the field is regenerated", async () => {
    const id = await draft();
    await issue(id);
    const { pdf_language: _, ...olderSnapshot } = (await read(id)).billingSnapshot as Record<string, string | null>;
    await prismadb.invoices.update({ where: { id }, data: { billingSnapshot: olderSnapshot } });
    mockGetUser.mockResolvedValueOnce({ id: mockSessionUser.id, role: "admin", userLanguage: "cz" });

    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });
    expect(printedLanguage()).toBe("en");
  });

  it("records who regenerated the PDF, the old file and the new one, and changes nothing else", async () => {
    const id = await draft();
    await issue(id, "invoices/first.pdf");
    const before = await read(id);

    jest.mocked(uploadInvoicePdf).mockResolvedValueOnce("invoices/second.pdf");
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });

    const after = await read(id);
    expect(after.activity.at(-1)).toMatchObject({
      action: "PDF_REGENERATED",
      actorId: mockSessionUser.id,
      meta: { previousKey: "invoices/first.pdf", key: "invoices/second.pdf" },
    });
    expect(after).toEqual({
      ...before,
      pdfStorageKey: "invoices/second.pdf",
      pdfGeneratedAt: expect.any(Date),
      updatedAt: expect.any(Date),
      activity: [...before.activity, expect.anything()],
    });
  });

  it("keeps pointing at the old file when the upload or the database write fails", async () => {
    const id = await draft();
    await issue(id);
    const before = await read(id);

    jest.mocked(uploadInvoicePdf).mockRejectedValueOnce(new Error("storage down"));
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: false });
    expect(await read(id)).toEqual(before);

    // The activity row cannot be written for a user that does not exist
    mockGetUser.mockResolvedValueOnce({ id: TEST_USER_ID_PLACEHOLDER, role: "admin" });
    jest.mocked(uploadInvoicePdf).mockResolvedValueOnce("invoices/second.pdf");
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: false });
    expect(await read(id)).toEqual(before);
  });

  it("records which PDF each e-mail carried", async () => {
    const id = await draft();
    jest.mocked(uploadInvoicePdf).mockResolvedValueOnce("invoices/first.pdf").mockResolvedValueOnce("invoices/second.pdf");
    await issue(id);
    await sendInvoiceEmail({ invoiceId: id, to: "customer@example.com" });
    await regenerateInvoicePdf(id);
    await sendInvoiceEmail({ invoiceId: id, to: "customer@example.com" });

    const sent = (await read(id)).activity.filter((a) => a.action === "SENT" || a.action === "EMAIL_SENT");
    expect(sent.map((a) => [a.action, (a.meta as { key?: string }).key])).toEqual([
      ["SENT", "invoices/first.pdf"],
      ["EMAIL_SENT", "invoices/second.pdf"],
    ]);
  });

  it("refuses to regenerate the PDF of another user's invoice", async () => {
    const id = await draft();
    await issue(id);
    const before = await read(id);
    jest.mocked(uploadInvoicePdf).mockClear();

    mockGetUser.mockResolvedValueOnce({ id: TEST_USER_ID_PLACEHOLDER, role: "user" });
    expect(await regenerateInvoicePdf(id)).toEqual({ ok: false, error: "Forbidden" });
    expect(uploadInvoicePdf).not.toHaveBeenCalled();
    expect(await read(id)).toEqual(before);
  });

  it.each([
    ["changed", 21, (id: string) => prismadb.invoice_TaxRates.update({ where: { id }, data: { rate: 12 } })],
    ["changed from zero", 0, (id: string) => prismadb.invoice_TaxRates.update({ where: { id }, data: { rate: 21 } })],
    ["deleted", 21, (id: string) => prismadb.invoice_TaxRates.delete({ where: { id } })],
  ])("prints the VAT rate of the issue date after the tax rate was %s", async (_, rate, edit) => {
    const taxRate = await prismadb.invoice_TaxRates.create({ data: { name: "Lifecycle VAT", rate, active: false } });
    const id = await draft({
      lineItems: [{ position: 0, description: "Chair", quantity: 2, unitPrice: 500, taxRateId: taxRate.id }],
    });
    await issue(id);
    const issued = jest.mocked(renderInvoicePdf).mock.lastCall?.[0];
    expect(issued?.lineItems[0].taxRate).toBe(String(rate));
    expect(issued?.vatBreakdown).toMatchObject([{ rate: String(rate), base: "1000", vat: String(rate * 10) }]);

    await edit(taxRate.id);
    expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });
    expect(jest.mocked(renderInvoicePdf).mock.lastCall?.[0]).toEqual(issued);
    await prismadb.invoice_TaxRates.deleteMany({ where: { id: taxRate.id } });
  });

  it("keeps a regenerated PDF that was ready before the one from issuing", async () => {
    const id = await draft();
    jest.mocked(uploadInvoicePdf).mockImplementationOnce(async () => {
      jest.mocked(uploadInvoicePdf).mockResolvedValueOnce("invoices/regenerated.pdf");
      expect(await regenerateInvoicePdf(id)).toMatchObject({ ok: true });
      return "invoices/from-issue.pdf";
    });
    await issueInvoice({ invoiceId: id });
    expect((await read(id)).pdfStorageKey).toBe("invoices/regenerated.pdf");
  });

  it("leaves a full trail when the PDF is regenerated twice at once", async () => {
    const id = await draft();
    await issue(id, "invoices/0.pdf");

    let upload = 0;
    let release = () => {};
    const bothUploaded = new Promise<void>((resolve) => (release = resolve));
    const uploadTogether = async () => {
      const key = `invoices/${++upload}.pdf`;
      if (upload === 2) release();
      await bothUploaded;
      return key;
    };
    jest.mocked(uploadInvoicePdf).mockImplementationOnce(uploadTogether).mockImplementationOnce(uploadTogether);
    await Promise.all([regenerateInvoicePdf(id), regenerateInvoicePdf(id)]);

    const { pdfStorageKey, activity } = await read(id);
    const steps = activity.filter((a) => a.action === "PDF_REGENERATED").map((a) => a.meta as { previousKey: string; key: string });
    const first = steps.find((s) => s.previousKey === "invoices/0.pdf");
    const second = steps.find((s) => s.previousKey === first?.key);
    expect(steps).toHaveLength(2);
    expect(second?.key).toBe(pdfStorageKey);
  });
});

describe("a number that an invoice already has", () => {
  const seriesIds: string[] = [];
  const REAL_TIMERS = ["nextTick", "setImmediate", "setTimeout", "setInterval", "clearTimeout", "clearInterval", "clearImmediate", "queueMicrotask", "performance", "hrtime"] as const;
  const newTag = () => `T${Math.random().toString(36).slice(2, 10)}`;

  beforeAll(() => jest.useFakeTimers({ doNotFake: [...REAL_TIMERS] }));
  afterAll(async () => {
    jest.useRealTimers();
    await deleteInvoices({ seriesId: { in: seriesIds } });
    await prismadb.invoice_Series.deleteMany({ where: { id: { in: seriesIds } } });
  });

  const addSeries = async (prefixTemplate: string, resetPolicy: string) => {
    const { id } = await prismadb.invoice_Series.create({ data: { name: "Skip test", prefixTemplate, resetPolicy } });
    seriesIds.push(id);
    return id;
  };
  const issue = async (seriesId: string, at: string) => {
    jest.setSystemTime(new Date(at));
    const draft = await createInvoice(draftPayload({ seriesId }));
    createdInvoiceIds.push(draft.id);
    const issued = await issueInvoice({ invoiceId: draft.id });
    if ("error" in issued) throw new Error(issued.error);
    return issued.number;
  };

  it("comes from the new year's series when issued just after midnight on 1 January in Prague", async () => {
    const tag = newTag();
    const yearly = await addSeries(`${tag}-{YYYY}-{####}`, "YEARLY");
    const monthly = await addSeries(`${tag}M-{YYYY}-{MM}-{####}`, "MONTHLY");
    expect(await issue(yearly, "2026-12-31T12:00:00Z")).toBe(`${tag}-2026-0001`);
    expect(await issue(monthly, "2026-12-31T12:00:00Z")).toBe(`${tag}M-2026-12-0001`);

    // 1 January 2027, 00:30 in Prague; still 31 December in UTC
    jest.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    const draft = await createInvoice(draftPayload({ seriesId: yearly }));
    createdInvoiceIds.push(draft.id);
    const issued = await issueInvoice({ invoiceId: draft.id });
    if ("error" in issued) throw new Error(issued.error);
    expect(new Date(issued.issueDate!).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(issued.number).toBe(`${tag}-2027-0001`);
    expect(await issue(monthly, "2026-12-31T23:30:00Z")).toBe(`${tag}M-2027-01-0001`);

    // Later that day the series runs on, it does not restart
    expect(await issue(yearly, "2027-01-01T10:00:00Z")).toBe(`${tag}-2027-0002`);
    expect(await issue(monthly, "2027-01-01T10:00:00Z")).toBe(`${tag}M-2027-01-0002`);
  });

  it("is skipped after a yearly series was monthly for a while", async () => {
    const tag = newTag();
    const id = await addSeries(`${tag}-{YYYY}-{####}`, "YEARLY");
    const edit = (prefixTemplate: string, resetPolicy: string) => prismadb.invoice_Series.update({ where: { id }, data: { prefixTemplate, resetPolicy } });
    for (const n of [1, 2, 3]) expect(await issue(id, "2027-05-10T10:00:00Z")).toBe(`${tag}-2027-000${n}`);
    await edit(`${tag}-{YYYY}-{MM}-{####}`, "MONTHLY");
    expect(await issue(id, "2027-06-10T10:00:00Z")).toBe(`${tag}-2027-06-0001`);
    await edit(`${tag}-{YYYY}-{####}`, "YEARLY");
    expect(await issue(id, "2027-06-11T10:00:00Z")).toBe(`${tag}-2027-0004`);
    expect(await issue(id, "2027-06-12T10:00:00Z")).toBe(`${tag}-2027-0005`);
  });

  it("is the first free one after the template was changed and changed back, without a gap", async () => {
    const tag = newTag();
    const id = await addSeries(`${tag}-{YYYY}-{####}`, "YEARLY");
    const edit = async (prefixTemplate: string, resetPolicy: string) => {
      const res = await PATCH(new NextRequest("http://localhost/", { method: "PATCH", body: JSON.stringify({ prefixTemplate, resetPolicy }) }), { params: Promise.resolve({ id }) });
      expect(res.status).toBe(200);
    };
    const numbers: (string | null)[] = [];
    for (let n = 0; n < 3; n++) numbers.push(await issue(id, "2027-05-10T10:00:00Z"));
    await edit(`${tag}-{YYYY}-{MM}-{####}`, "MONTHLY");
    for (let n = 0; n < 5; n++) numbers.push(await issue(id, "2027-06-10T10:00:00Z"));
    await edit(`${tag}-{YYYY}-{####}`, "YEARLY");
    for (let n = 0; n < 2; n++) numbers.push(await issue(id, "2027-06-11T10:00:00Z"));
    expect(numbers).toEqual(["0001", "0002", "0003", "06-0001", "06-0002", "06-0003", "06-0004", "06-0005", "0004", "0005"].map((n) => `${tag}-2027-${n}`));
  });

  it("is after the highest one of the new template after an edit, not in an older hole", async () => {
    const tag = newTag();
    const id = await addSeries(`${tag}-{YYYY}-{MM}-{####}`, "MONTHLY");
    // 0005 was skipped once; 0040 is the last one issued this year
    await prismadb.invoices.createMany({
      data: [1, 2, 3, 4, ...Array.from({ length: 35 }, (_, i) => i + 6)].map((n) => ({
        accountId: testAccountId, createdBy: mockSessionUser.id, currency: "USD", seriesId: id, status: "ISSUED" as const, number: `${tag}-2027-${String(n).padStart(4, "0")}`,
      })),
    });
    jest.setSystemTime(new Date("2027-06-10T10:00:00Z"));
    const res = await PATCH(new NextRequest("http://localhost/", { method: "PATCH", body: JSON.stringify({ prefixTemplate: `${tag}-{YYYY}-{####}`, resetPolicy: "YEARLY" }) }), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
    expect(await issue(id, "2027-06-10T11:00:00Z")).toBe(`${tag}-2027-0041`);
  });

  const editTo = async (id: string, prefixTemplate: string, resetPolicy: string) => {
    jest.setSystemTime(new Date("2027-06-10T10:00:00Z"));
    const res = await PATCH(new NextRequest("http://localhost/", { method: "PATCH", body: JSON.stringify({ prefixTemplate, resetPolicy }) }), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
  };
  const addNumbers = (seriesId: string, numbers: string[]) =>
    prismadb.invoices.createMany({
      data: numbers.map((number) => ({ accountId: testAccountId, createdBy: mockSessionUser.id, currency: "USD", seriesId, status: "ISSUED" as const, number })),
    });

  it("leaves out a number too long for the counter when it goes on after an edit", async () => {
    const tag = newTag();
    const id = await addSeries(`${tag}-{YYYY}-{MM}-{####}`, "MONTHLY");
    await addNumbers(id, [`${tag}-2027-0001`, `${tag}-2027-0002`, `${tag}-2027-0003`, `${tag}-2027-9999999999`]);
    await editTo(id, `${tag}-{YYYY}-{####}`, "YEARLY");
    expect(await issue(id, "2027-06-10T11:00:00Z")).toBe(`${tag}-2027-0004`);
  });

  it("reads _ in a template as itself when it goes on after an edit", async () => {
    const tag = newTag();
    const id = await addSeries(`${tag}_{YYYY}-{MM}-{####}`, "MONTHLY");
    await addNumbers(id, [`${tag}_2027-0001`, `${tag}_2027-0002`, `${tag}_2027-0003`, `${tag}X2027-0050`]);
    await editTo(id, `${tag}_{YYYY}-{####}`, "YEARLY");
    expect(await issue(id, "2027-06-10T11:00:00Z")).toBe(`${tag}_2027-0004`);
  });

  it("is given to both invoices of a pair issued at the same moment, one after the other", async () => {
    const tag = newTag();
    const one = await addSeries(`${tag}-{YYYY}-{##}`, "YEARLY");
    const ids = [one, one, await addSeries(`${tag}-B-{YYYY}-{##}`, "YEARLY")];
    for (let round = 0; round < 4; round++) {
      const results = await Promise.allSettled(ids.map((id) => issue(id, "2027-05-10T10:00:00Z")));
      expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    }
    const issued = await prismadb.invoices.findMany({ where: { seriesId: { in: ids } }, select: { number: true } });
    expect(issued.map((i) => i.number).sort()).toEqual([
      ...["01", "02", "03", "04", "05", "06", "07", "08"].map((n) => `${tag}-2027-${n}`),
      ...["01", "02", "03", "04"].map((n) => `${tag}-B-2027-${n}`),
    ].sort());
  });

  it("is skipped when another series with the same template gave it", async () => {
    const tag = newTag();
    const [first, second] = [await addSeries(`${tag}-{YYYY}-{##}`, "YEARLY"), await addSeries(`${tag}-{YYYY}-{##}`, "YEARLY")];
    const numbers: (string | null)[] = [];
    for (const id of [first, first, second, first, second]) numbers.push(await issue(id, "2027-05-10T10:00:00Z"));
    expect(numbers).toEqual(["01", "02", "03", "04", "05"].map((n) => `${tag}-2027-${n}`));
  });

  it("is never given twice by two such series at the same moment", async () => {
    const tag = newTag();
    const ids = [await addSeries(`${tag}-{YYYY}-{##}`, "YEARLY"), await addSeries(`${tag}-{YYYY}-{##}`, "YEARLY")];
    for (let round = 0; round < 5; round++) await Promise.allSettled(ids.map((id) => issue(id, "2027-05-10T10:00:00Z")));
    const issued = await prismadb.invoices.findMany({ where: { seriesId: { in: ids }, number: { not: null } } });
    expect(issued.length).toBeGreaterThanOrEqual(5);
    expect(new Set(issued.map((i) => i.number)).size).toBe(issued.length);
  });

  it("is skipped when the clock steps back over the turn of a month", async () => {
    const tag = newTag();
    const id = await addSeries(`${tag}-{YYYY}-{MM}-{#}`, "MONTHLY");
    const numbers: (string | null)[] = [];
    // The month turns at midnight in Prague (22:00 UTC in summer)
    for (const at of ["2027-05-31T21:59:00Z", "2027-05-31T21:59:59Z", "2027-05-31T22:00:01Z", "2027-05-31T21:59:58Z", "2027-05-31T22:00:02Z"]) numbers.push(await issue(id, at));
    expect(numbers).toEqual(["05-1", "05-2", "06-1", "05-3", "06-2"].map((n) => `${tag}-2027-${n}`));
  });

  it("is skipped also by a series that is thousands behind", async () => {
    const tag = newTag();
    const full = await addSeries(`${tag}-{####}`, "NEVER");
    await prismadb.invoices.createMany({
      data: Array.from({ length: 2500 }, (_, i) => ({
        accountId: testAccountId, createdBy: mockSessionUser.id, currency: "USD", seriesId: full, status: "ISSUED" as const, number: `${tag}-${String(i + 1).padStart(4, "0")}`,
      })),
    });
    expect(await issue(await addSeries(`${tag}-{####}`, "NEVER"), "2027-05-10T10:00:00Z")).toBe(`${tag}-2501`);
  });
});

describe("deleting an invoice series", () => {
  const addSeries = () => prismadb.invoice_Series.create({ data: { name: "Delete test", prefixTemplate: `D${Math.random().toString(36).slice(2, 10)}-{YYYY}-{#}`, resetPolicy: "YEARLY" } });
  const remove = (id: string) => DELETE(new NextRequest("http://localhost/", { method: "DELETE" }), { params: Promise.resolve({ id }) });
  const draftIn = async (seriesId: string) => {
    const draft = await createInvoice(draftPayload({ seriesId }));
    createdInvoiceIds.push(draft.id);
    return draft.id;
  };

  it("is refused once an invoice has a number from it, also a cancelled one", async () => {
    const { id } = await addSeries();
    const invoiceId = await draftIn(id);
    await issueInvoice({ invoiceId });
    await prismadb.invoices.update({ where: { id: invoiceId }, data: { status: "CANCELLED" } });
    const res = await remove(id);
    expect([res.status, await res.json()]).toEqual([409, { error: "seriesInUse" }]);
    expect(await prismadb.invoices.findUniqueOrThrow({ where: { id: invoiceId } })).toMatchObject({ seriesId: id });
  });

  it("works for a series without numbered invoices and keeps the drafts", async () => {
    const { id } = await addSeries();
    const invoiceId = await draftIn(id);
    expect((await remove(id)).status).toBe(200);
    expect(await prismadb.invoice_Series.findUnique({ where: { id } })).toBeNull();
    expect(await prismadb.invoices.findUniqueOrThrow({ where: { id: invoiceId } })).toMatchObject({ status: "DRAFT", seriesId: null });
  });

  it("never takes the series from an invoice that is being issued", async () => {
    const { id } = await addSeries();
    const invoiceId = await draftIn(id);
    await Promise.allSettled([issueInvoice({ invoiceId }), remove(id)]);
    const { number, seriesId } = await prismadb.invoices.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(number === null || seriesId === id).toBe(true);
  });
});
