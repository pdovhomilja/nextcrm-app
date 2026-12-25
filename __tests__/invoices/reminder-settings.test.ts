jest.mock("@/lib/prisma", () => ({ prismadb: { invoice_Settings: { findFirst: jest.fn(async () => ({ id: "s1" })), update: jest.fn() } } }));
jest.mock("@/lib/authz", () => ({
  requireRole: jest.fn(),
  AuthenticationError: class extends Error {},
  AuthorizationError: class extends Error {},
}));
jest.mock("@/lib/invoices/storage", () => ({ uploadInvoiceLogo: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));

import { prismadb } from "@/lib/prisma";
import { AuthorizationError, requireRole } from "@/lib/authz";
import { saveInvoiceSettings, type InvoiceSettingsInput } from "@/app/[locale]/(routes)/admin/invoices/settings/_actions/invoice-settings";

const save = (reminderDays: number[]) =>
  saveInvoiceSettings({
    baseCurrency: "EUR", defaultSeriesId: null, defaultTaxRateId: null, defaultDueDays: 14, reminderDays,
    companyName: "Seller", companyAddress: "Street 1", companyCity: "City", companyZip: "1", companyCountry: "CZ", companyRegNo: "1",
    ...Object.fromEntries(["bankName", "bankAccount", "iban", "swift", "footerText", "companyVatId", "companyTaxId", "companyEmail", "companyPhone", "companyWebsite"].map((k) => [k, null])),
  } as InvoiceSettingsInput);

const update = prismadb.invoice_Settings.update as jest.Mock;
beforeEach(() => jest.clearAllMocks());

it.each([
  [[], []],
  [[14, 3, 7, 3], [3, 7, 14]],
  [[1, 365], [1, 365]],
])("saves %j as %j", async (days, saved) => {
  expect(await save(days)).toMatchObject({ ok: true });
  expect(update.mock.calls[0][0].data.reminderDays).toEqual(saved);
});

it.each([[[0]], [[-3]], [[366]], [[2.5]], [[3, NaN]], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]])("refuses %j", async (days) => {
  const result = await save(days);
  expect(result).toMatchObject({ ok: false });
  expect(Object.keys((result as { fieldErrors: object }).fieldErrors)[0]).toMatch(/^reminderDays/);
  expect(update).not.toHaveBeenCalled();
});

it("is for admins only", async () => {
  jest.mocked(requireRole).mockRejectedValueOnce(new AuthorizationError("no"));
  expect(await save([3])).toEqual({ ok: false, error: "Forbidden" });
  expect(update).not.toHaveBeenCalled();
});
