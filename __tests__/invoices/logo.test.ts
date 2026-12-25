import sharp from "sharp";

const send = jest.fn();
jest.mock("@/lib/minio", () => ({ MINIO_BUCKET: "bucket", minioClient: { send: (command: unknown) => send(command) }, presignGet: jest.fn() }));
const update = jest.fn();
jest.mock("@/lib/prisma", () => ({
  prismadb: { invoice_Settings: { findFirst: async () => ({ id: "s1" }), update: (args: unknown) => update(args) } },
}));
jest.mock("@/lib/authz", () => ({
  requireRole: jest.fn(),
  AuthenticationError: class extends Error {},
  AuthorizationError: class extends Error {},
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));

import { AuthorizationError, requireRole } from "@/lib/authz";
import { normalizeLogo } from "@/lib/invoices/logo";
import { getInvoiceLogo } from "@/lib/invoices/storage";
import { saveInvoiceSettings, type InvoiceSettingsInput } from "@/app/[locale]/(routes)/admin/invoices/settings/_actions/invoice-settings";

const settings = {
  baseCurrency: "EUR", defaultSeriesId: null, defaultTaxRateId: null, defaultDueDays: 14, reminderDays: [],
  companyName: "Seller", companyAddress: "Street 1", companyCity: "City", companyZip: "1", companyCountry: "CZ", companyRegNo: "1",
  bankName: null, bankAccount: null, iban: null, swift: null, footerText: null,
  companyVatId: null, companyTaxId: null, companyEmail: null, companyPhone: null, companyWebsite: null,
} as InvoiceSettingsInput;

const image = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: "#c00" } });
const file = (body: Buffer | string) => new File([typeof body === "string" ? body : new Uint8Array(body)], "logo.png");

beforeEach(() => jest.clearAllMocks());

describe("normalizeLogo", () => {
  it.each(["png", "jpeg", "webp"] as const)("makes a small PNG of a %s image and keeps its proportions", async (format) => {
    const png = await normalizeLogo(await image(1600, 400).toFormat(format).toBuffer());
    expect(await sharp(png!).metadata()).toMatchObject({ format: "png", width: 800, height: 200 });
  });

  it("does not enlarge a small image", async () => {
    expect(await sharp((await normalizeLogo(await image(40, 20).png().toBuffer()))!).metadata()).toMatchObject({ width: 40, height: 20 });
  });

  it.each([
    ["an SVG", '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'],
    ["text", "not an image"],
    ["an empty file", ""],
  ])("refuses %s", async (_name, body) => {
    expect(await normalizeLogo(Buffer.from(body))).toBeNull();
  });

  it("refuses a cut-off image", async () => {
    const png = await sharp({ create: { width: 300, height: 300, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 30 }, background: "#000" } }).png().toBuffer();
    expect(await normalizeLogo(png.subarray(0, png.length / 2))).toBeNull();
  });
});

describe("saving the settings", () => {
  it("stores a new logo and its key", async () => {
    expect(await saveInvoiceSettings(settings, file(await image(100, 50).png().toBuffer()))).toMatchObject({ ok: true });
    const { Key, ContentType } = send.mock.calls[0][0].input;
    expect(Key).toMatch(/^invoices\/logo\/.+\.png$/);
    expect(ContentType).toBe("image/png");
    expect(update.mock.calls[0][0].data.logoKey).toBe(Key);
  });

  it("removes the logo with null and leaves it alone when none is sent", async () => {
    await saveInvoiceSettings(settings, null);
    await saveInvoiceSettings(settings);
    expect(update.mock.calls[0][0].data.logoKey).toBeNull();
    expect(update.mock.calls[1][0].data).not.toHaveProperty("logoKey");
    expect(send).not.toHaveBeenCalled();
  });

  it.each([["text", () => "not an image"], ["more than 500 KB", () => Buffer.alloc(500 * 1024 + 1)]])("refuses %s and saves nothing", async (_name, body) => {
    expect(await saveInvoiceSettings(settings, file(body()))).toMatchObject({ ok: false, fieldErrors: { logo: "logoInvalid" } });
    expect(send).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("is for admins only", async () => {
    jest.mocked(requireRole).mockRejectedValueOnce(new AuthorizationError("no"));
    expect(await saveInvoiceSettings(settings, file("x"))).toEqual({ ok: false, error: "Forbidden" });
    expect(send).not.toHaveBeenCalled();
  });
});

it("an unreadable logo does not hold up the invoice", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  send.mockRejectedValueOnce(new Error("NoSuchKey"));
  expect(await getInvoiceLogo("invoices/logo/x.png")).toBeUndefined();
  expect(await getInvoiceLogo(null)).toBeUndefined();
});
