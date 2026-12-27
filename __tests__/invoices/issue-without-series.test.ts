jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => ({ id: "u1", role: "admin" })) }));
jest.mock("@/lib/invoices/fx", () => ({ fetchFxRate: jest.fn() }));
jest.mock("@/lib/invoices/pdf/render", () => ({ renderInvoicePdf: jest.fn() }));
jest.mock("@/lib/invoices/storage", () => ({ getInvoiceLogo: jest.fn(), uploadInvoicePdf: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    invoices: {
      findUniqueOrThrow: jest.fn(async () => ({
        status: "DRAFT", createdBy: "u1", seriesId: null, currency: "EUR",
        lineItems: [{ taxRateId: null, lineVat: 0, taxRate: null }],
      })),
    },
    invoice_Settings: { findFirst: jest.fn(async () => ({ baseCurrency: "EUR", defaultSeriesId: null })) },
    $transaction: jest.fn(),
  },
}));

import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { prismadb } from "@/lib/prisma";

// Returned, not thrown: production hides the message of a thrown error, and the user would not learn what to do
it("says so when neither the invoice nor the settings have a number series", async () => {
  expect(await issueInvoice({ invoiceId: "7b0c1b1e-6a53-4c39-9a35-0f6c2f0f7a11" })).toEqual({ error: "NO_SERIES" });
  expect(prismadb.$transaction).not.toHaveBeenCalled();
});
