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
  uploadInvoicePdf: jest.fn().mockResolvedValue("invoices/test/fake.pdf"),
}));

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

/* ------------------------------------------------------------------
 * Imports
 * ------------------------------------------------------------------ */

import { createInvoice } from "@/actions/invoices/create-invoice";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { cancelInvoice } from "@/actions/invoices/cancel-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { addPayment } from "@/actions/invoices/add-payment";
import { regenerateInvoicePdf } from "@/actions/invoices/regenerate-pdf";
import { renderInvoicePdf } from "@/lib/invoices/pdf/render";
import { uploadInvoicePdf } from "@/lib/invoices/storage";
import { fetchFxRate } from "@/lib/invoices/fx";
import { prismadb } from "@/lib/prisma";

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
  // user up in the DB, so the id must exist. Create one on a fresh DB (CI).
  let existingUser = await prismadb.users.findFirst({
    where: { role: "admin" },
  });
  if (!existingUser) {
    existingUser = await prismadb.users.create({
      data: { email: "lifecycle-test@example.com", role: "admin" },
    });
  }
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

  // Find or create a series + settings (required for issuing)
  let series = await prismadb.invoice_Series.findFirst();
  if (!series) {
    series = await prismadb.invoice_Series.create({
      data: {
        name: "Test Series",
        // Must contain a {####} counter placeholder (formatNumber's syntax) —
        // without it every issued invoice formats to the same number and
        // collides on the (seriesId, number) unique constraint.
        prefixTemplate: "INV-{YYYY}-{####}",
        resetPolicy: "YEARLY",
        counter: 0,
        active: true,
      },
    });
  }
  testSeriesId = series.id;

  let settings = await prismadb.invoice_Settings.findFirst();
  if (!settings) {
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
    expect(dup.originalInvoiceId).toBe(draft.id);
  });

  it("prevents editing an issued invoice", async () => {
    const draft = await createInvoice(draftPayload());
    createdInvoiceIds.push(draft.id);

    await issueInvoice({ invoiceId: draft.id });

    await expect(
      updateInvoice(draft.id, { publicNotes: "Should fail" })
    ).rejects.toThrow();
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
    await prismadb.invoices.deleteMany({ where: { accountId: czechAccountId } });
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
    expect((await read(id)).pdfLanguage).toBe("cz");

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

  it("keeps a chosen language in a duplicate; one that came from the country follows it again", async () => {
    const chosen = await draft({ pdfLanguage: "en" });
    const fromCountry = await draft();
    await issue(chosen);
    await issue(fromCountry);

    const copies = [await duplicateInvoice(chosen), await duplicateInvoice(fromCountry)];
    createdInvoiceIds.push(...copies.map((c) => c.id));
    expect(copies.map((c) => c.pdfLanguage)).toEqual(["en", null]);
  });

  it("stays English when an invoice from before the field is regenerated", async () => {
    const id = await draft();
    await issue(id);
    await prismadb.invoices.update({ where: { id }, data: { pdfLanguage: null } });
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
