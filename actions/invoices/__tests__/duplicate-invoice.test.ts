jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    invoices: { findUniqueOrThrow: jest.fn(), create: jest.fn() },
    crm_Accounts: { findFirst: jest.fn() },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { duplicateInvoice } from "../duplicate-invoice";

const gs = getSession as jest.MockedFunction<typeof getSession>;
const fu = prismadb.users.findUnique as jest.MockedFunction<typeof prismadb.users.findUnique>;
const fi = prismadb.invoices.findUniqueOrThrow as jest.MockedFunction<typeof prismadb.invoices.findUniqueOrThrow>;
const fa = prismadb.crm_Accounts.findFirst as jest.MockedFunction<typeof prismadb.crm_Accounts.findFirst>;
const ci = prismadb.invoices.create as jest.MockedFunction<typeof prismadb.invoices.create>;

beforeEach(() => jest.clearAllMocks());

describe("duplicateInvoice", () => {
  it("throws when unauthenticated", async () => {
    gs.mockResolvedValue(null as any);
    await expect(duplicateInvoice("i1")).rejects.toThrow();
    expect(ci).not.toHaveBeenCalled();
  });

  it("throws when user cannot read source invoice", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "user" } as any);
    fi.mockResolvedValue({ id: "src", createdBy: "other", status: "ISSUED", accountId: "a1", lineItems: [] } as any);
    await expect(duplicateInvoice("i1")).rejects.toThrow(/forbidden/i);
    expect(ci).not.toHaveBeenCalled();
  });

  it("throws when user cannot write the copied accountId", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "user" } as any);
    fi.mockResolvedValue({ id: "src", createdBy: "u", status: "ISSUED", accountId: "a1", lineItems: [] } as any);
    fa.mockResolvedValue(null);
    await expect(duplicateInvoice("i1")).rejects.toThrow(/forbidden/i);
    expect(ci).not.toHaveBeenCalled();
  });

  it("succeeds when both checks pass", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "user" } as any);
    fi.mockResolvedValue({ id: "src", createdBy: "u", status: "ISSUED", accountId: "a1", lineItems: [], type: "INVOICE", currency: "USD", subtotal: "0", discountTotal: "0", vatTotal: "0", grandTotal: "0" } as any);
    fa.mockResolvedValue({ id: "a1" } as any);
    ci.mockResolvedValue({ id: "new" } as any);
    await duplicateInvoice("i1");
    expect(ci).toHaveBeenCalledTimes(1);
  });

  it("copies what is invoiced, but nothing that belongs to the original document", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "admin" } as any);
    fa.mockResolvedValue({ id: "a1" } as any);
    ci.mockResolvedValue({ id: "new" } as any);
    const line = {
      position: 0, productId: "p1", description: "Support", quantity: "2", unitPrice: "50", discountPercent: "10",
      unitCode: "HUR", vatCategory: "E", exemptionReason: "Article 135", vatexCode: "VATEX-EU-135-1A",
      taxRateId: "t1", lineSubtotal: "90", lineVat: "18.9", lineTotal: "108.9",
    };
    const copied = {
      type: "INVOICE", accountId: "a1", seriesId: "s1", currency: "EUR", publicNotes: "Thank you", internalNotes: "VIP",
      pdfLanguage: "cz", bankName: "Bank", bankAccount: "1/0100", iban: "CZ65", swift: "KOMB",
      subtotal: "100", discountTotal: "10", vatTotal: "18.9", grandTotal: "108.9",
    };
    const day = new Date("2026-11-15T00:00:00Z");
    fi.mockResolvedValue({
      ...copied, lineItems: [{ ...line, id: "l1", invoiceId: "src", taxRateSnapshot: "21" }],
      id: "src", createdBy: "other", status: "OVERDUE", number: "INV-2026-0001", numberOverridden: true,
      issueDate: day, taxableSupplyDate: day, dueDate: day, variableSymbol: "20260001",
      baseCurrency: "CZK", fxRateToBase: "24.5", billingSnapshot: { name: "Old name" }, paidTotal: "8.9", balanceDue: "100",
      pdfStorageKey: "invoices/src.pdf", pdfGeneratedAt: day,
      reminderCount: 2, lastReminderAt: day, lastReminderDay: 35, remindersPaused: true,
    } as any);

    await duplicateInvoice("src");

    // The whole object: a field added to the copy has to be added here on purpose
    expect(ci.mock.calls[0][0]).toEqual({
      data: {
        ...copied, status: "DRAFT", createdBy: "u", originalInvoiceId: "src", balanceDue: "108.9",
        lineItems: { create: [line] },
        activity: { create: { actorId: "u", action: "DUPLICATED", meta: { sourceInvoiceId: "src" } } },
      },
    });
  });
});
