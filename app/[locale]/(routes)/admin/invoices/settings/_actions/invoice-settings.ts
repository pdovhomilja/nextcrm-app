"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { zodErrorMap } from "@/i18n/zod-error-map";
import { prismadb } from "@/lib/prisma";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { normalizeLogo } from "@/lib/invoices/logo";
import { MAX_LOGO_BYTES } from "@/lib/invoices/logo-size";
import { uploadInvoiceLogo } from "@/lib/invoices/storage";

const requiredStr = (max: number) => z.string().trim().min(1).max(max);

const optionalStr = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .or(z.literal("").transform(() => null));

const settingsSchema = z.object({
  baseCurrency: z.string().length(3),
  defaultSeriesId: z.uuid().nullable(),
  defaultTaxRateId: z.uuid().nullable(),
  defaultDueDays: z
    .number()
    .int()
    .min(1)
    .max(365),
  // Empty: no reminders
  reminderDays: z
    .array(z.number().int().min(1).max(365))
    .max(10)
    .transform((days) => Array.from(new Set(days)).sort((a, b) => a - b)),

  bankName: optionalStr(200),
  bankAccount: optionalStr(100),
  iban: optionalStr(50),
  swift: optionalStr(20),
  footerText: optionalStr(1000),

  // Required company identity fields
  companyName: requiredStr(200),
  companyAddress: requiredStr(300),
  companyCity: requiredStr(100),
  companyZip: requiredStr(20),
  companyCountry: requiredStr(100),
  companyRegNo: requiredStr(50),

  // Optional company fields
  companyVatId: optionalStr(50),
  companyTaxId: optionalStr(50),
  companyEmail: z
    .email()
    .max(200)
    .nullable()
    .or(z.literal("").transform(() => null)),
  companyPhone: optionalStr(50),
  companyWebsite: optionalStr(300),
});

export type InvoiceSettingsInput = z.infer<typeof settingsSchema>;

export type FieldErrors = Record<string, string>;

export type ActionResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

/** `logo`: a new image, null to remove the current one, undefined to leave it as it is. */
export async function saveInvoiceSettings(
  input: InvoiceSettingsInput,
  logo?: File | null
): Promise<ActionResult> {
  try {
    await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) return { ok: false, error: "Unauthorized" };
    if (e instanceof AuthorizationError) return { ok: false, error: "Forbidden" };
    throw e;
  }

  const parsed = settingsSchema.safeParse(input, { error: zodErrorMap(await getTranslations("Validation")) });
  if (!parsed.success) {
    const fieldErrors: FieldErrors = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (path && !fieldErrors[path]) fieldErrors[path] = issue.message;
    }
    return {
      ok: false,
      error: "Please fix the highlighted fields",
      fieldErrors,
    };
  }

  let png: Buffer | null = null;
  if (logo) {
    png = logo.size <= MAX_LOGO_BYTES ? await normalizeLogo(Buffer.from(await logo.arrayBuffer())) : null;
    if (!png) {
      const t = await getTranslations("InvoicesAdminPage.settings");
      return { ok: false, error: "Please fix the highlighted fields", fieldErrors: { logo: t("logoInvalid") } };
    }
  }

  try {
    const data = {
      ...parsed.data,
      ...(logo !== undefined && { logoKey: png && (await uploadInvoiceLogo(png)) }),
    };
    const existing = await prismadb.invoice_Settings.findFirst();
    const settings = existing
      ? await prismadb.invoice_Settings.update({
          where: { id: existing.id },
          data,
        })
      : await prismadb.invoice_Settings.create({ data });

    revalidatePath("/admin/invoices/settings");
    return { ok: true, data: settings };
  } catch (err) {
    console.error("[saveInvoiceSettings] failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return { ok: false, error: message };
  }
}
