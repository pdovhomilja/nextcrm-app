"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { saveInvoiceSettings } from "../_actions/invoice-settings";
import type { InvoiceSettingsInput, FieldErrors } from "../_actions/invoice-settings";
import { mappedErrorText } from "@/lib/list-action-error";
import { MAX_LOGO_BYTES } from "@/lib/invoices/logo-size";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Currency {
  code: string;
  name: string;
}

interface Series {
  id: string;
  name: string;
}

interface TaxRate {
  id: string;
  name: string;
  rate: string;
}

interface Settings {
  id: string;
  baseCurrency: string;
  defaultSeriesId: string | null;
  defaultTaxRateId: string | null;
  defaultDueDays: number;
  reminderDays: number[];
  bankName: string | null;
  bankAccount: string | null;
  iban: string | null;
  swift: string | null;
  footerText: string | null;
  companyName: string | null;
  companyAddress: string | null;
  companyCity: string | null;
  companyZip: string | null;
  companyCountry: string | null;
  companyVatId: string | null;
  companyTaxId: string | null;
  companyRegNo: string | null;
  companyEmail: string | null;
  companyPhone: string | null;
  companyWebsite: string | null;
}

interface Props {
  settings: Settings | null;
  /** Data URL of the saved logo */
  logo?: string;
  currencies: Currency[];
  series: Series[];
  taxRates: TaxRate[];
}

export function InvoiceSettingsForm({
  settings,
  logo,
  currencies,
  series,
  taxRates,
}: Props) {
  const router = useRouter();
  const t = useTranslations("InvoicesAdminPage.settings");
  const tErr = useTranslations("DataTable");
  const tForm = useTranslations("InvoicesPage.form");
  const tCol = useTranslations("DataTable.columns");
  const tOrd = useTranslations("OrdersPage");
  const tLead = useTranslations("CrmLeadDetail");
  const tc = useTranslations("Common");
  const tCrm = useTranslations("CrmAccountForm");
  const example = (value: string) => t("example", { value });
  const [isPending, startTransition] = useTransition();
  const [errors, setErrors] = useState<FieldErrors>({});
  const clearError = (field: string) =>
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const { [field]: _, ...rest } = prev;
      return rest;
    });

  const [baseCurrency, setBaseCurrency] = useState(
    settings?.baseCurrency ?? "CZK"
  );
  const [defaultSeriesId, setDefaultSeriesId] = useState(
    settings?.defaultSeriesId ?? ""
  );
  const [defaultTaxRateId, setDefaultTaxRateId] = useState(
    settings?.defaultTaxRateId ?? ""
  );
  const [defaultDueDays, setDefaultDueDays] = useState(
    settings?.defaultDueDays?.toString() ?? "14"
  );
  const [reminderDays, setReminderDays] = useState(
    settings?.reminderDays.join(", ") ?? ""
  );
  const [bankName, setBankName] = useState(settings?.bankName ?? "");
  const [bankAccount, setBankAccount] = useState(
    settings?.bankAccount ?? ""
  );
  const [iban, setIban] = useState(settings?.iban ?? "");
  const [swift, setSwift] = useState(settings?.swift ?? "");
  const [footerText, setFooterText] = useState(settings?.footerText ?? "");
  const [companyName, setCompanyName] = useState(settings?.companyName ?? "");
  const [companyAddress, setCompanyAddress] = useState(settings?.companyAddress ?? "");
  const [companyCity, setCompanyCity] = useState(settings?.companyCity ?? "");
  const [companyZip, setCompanyZip] = useState(settings?.companyZip ?? "");
  const [companyCountry, setCompanyCountry] = useState(settings?.companyCountry ?? "");
  const [companyVatId, setCompanyVatId] = useState(settings?.companyVatId ?? "");
  const [companyTaxId, setCompanyTaxId] = useState(settings?.companyTaxId ?? "");
  const [companyRegNo, setCompanyRegNo] = useState(settings?.companyRegNo ?? "");
  const [companyEmail, setCompanyEmail] = useState(settings?.companyEmail ?? "");
  const [companyPhone, setCompanyPhone] = useState(settings?.companyPhone ?? "");
  const [companyWebsite, setCompanyWebsite] = useState(settings?.companyWebsite ?? "");

  // One field for the whole list, so an error of any entry ("reminderDays.1") belongs to it
  // undefined: keep the saved logo, null: remove it
  const [newLogo, setNewLogo] = useState<File | null>();
  const logoInput = useRef<HTMLInputElement>(null);
  const isReminderField = (field: string) => field.startsWith("reminderDays");
  const hasReminderError = Object.keys(errors).some(isReminderField);

  const handleSave = () => {
    const payload: InvoiceSettingsInput = {
      baseCurrency,
      defaultSeriesId: defaultSeriesId || null,
      defaultTaxRateId: defaultTaxRateId || null,
      defaultDueDays: parseInt(defaultDueDays) || 14,
      reminderDays: reminderDays.split(/[\s,;،]+/).filter(Boolean).map(Number),
      bankName: bankName || null,
      bankAccount: bankAccount || null,
      iban: iban || null,
      swift: swift || null,
      footerText: footerText || null,
      companyName,
      companyAddress,
      companyCity,
      companyZip,
      companyCountry,
      companyRegNo,
      companyVatId: companyVatId || null,
      companyTaxId: companyTaxId || null,
      companyEmail: companyEmail || null,
      companyPhone: companyPhone || null,
      companyWebsite: companyWebsite || null,
    };

    // Checked here too: Next.js refuses a larger request before the action sees it
    if (newLogo && newLogo.size > MAX_LOGO_BYTES) {
      setErrors({ logo: t("logoInvalid") });
      return;
    }
    setErrors({});
    startTransition(async () => {
      const res = await saveInvoiceSettings(payload, newLogo);
      if (res.ok) {
        setNewLogo(undefined);
        if (logoInput.current) logoInput.current.value = "";
        toast.success(t("saved"));
        router.refresh();
      } else {
        toast.error(mappedErrorText(tErr, res.error, t("saveFailed")));
        if (res.fieldErrors) setErrors(res.fieldErrors);
      }
    });
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          {t("companyDetails")}
        </h3>
        <div className="space-y-2">
          <Label>{tLead("companyName")} <span className="text-destructive">*</span></Label>
          <Input
            value={companyName}
            onChange={(e) => {
              setCompanyName(e.target.value);
              clearError("companyName");
            }}
            placeholder={example("Acme s.r.o.")}
            aria-invalid={!!errors.companyName}
          />
          {errors.companyName && (
            <p className="text-xs text-destructive">{errors.companyName}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label>{t("streetAddress")} <span className="text-destructive">*</span></Label>
          <Input
            value={companyAddress}
            onChange={(e) => {
              setCompanyAddress(e.target.value);
              clearError("companyAddress");
            }}
            placeholder={example("Wenceslas Square 1")}
            aria-invalid={!!errors.companyAddress}
          />
          {errors.companyAddress && (
            <p className="text-xs text-destructive">{errors.companyAddress}</p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{tOrd("city")} <span className="text-destructive">*</span></Label>
            <Input
              value={companyCity}
              onChange={(e) => {
                setCompanyCity(e.target.value);
                clearError("companyCity");
              }}
              aria-invalid={!!errors.companyCity}
            />
            {errors.companyCity && (
              <p className="text-xs text-destructive">{errors.companyCity}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{tOrd("postalCode")} <span className="text-destructive">*</span></Label>
            <Input
              value={companyZip}
              onChange={(e) => {
                setCompanyZip(e.target.value);
                clearError("companyZip");
              }}
              aria-invalid={!!errors.companyZip}
            />
            {errors.companyZip && (
              <p className="text-xs text-destructive">{errors.companyZip}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{tOrd("country")} <span className="text-destructive">*</span></Label>
            <Input
              value={companyCountry}
              onChange={(e) => {
                setCompanyCountry(e.target.value);
                clearError("companyCountry");
              }}
              placeholder={example("Czech Republic")}
              aria-invalid={!!errors.companyCountry}
            />
            {errors.companyCountry && (
              <p className="text-xs text-destructive">{errors.companyCountry}</p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{t("vatId")}</Label>
            <Input
              value={companyVatId}
              onChange={(e) => setCompanyVatId(e.target.value)}
              placeholder={example("CZ12345678")}
            />
          </div>
          <div className="space-y-2">
            <Label>{t("taxId")}</Label>
            <Input
              value={companyTaxId}
              onChange={(e) => setCompanyTaxId(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>{t("regNo")} <span className="text-destructive">*</span></Label>
            <Input
              value={companyRegNo}
              onChange={(e) => {
                setCompanyRegNo(e.target.value);
                clearError("companyRegNo");
              }}
              placeholder={example("12345678")}
              aria-invalid={!!errors.companyRegNo}
            />
            {errors.companyRegNo && (
              <p className="text-xs text-destructive">{errors.companyRegNo}</p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{tCol("email")}</Label>
            <Input
              type="email"
              value={companyEmail}
              onChange={(e) => {
                setCompanyEmail(e.target.value);
                clearError("companyEmail");
              }}
              aria-invalid={!!errors.companyEmail}
            />
            {errors.companyEmail && (
              <p className="text-xs text-destructive">{errors.companyEmail}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{tCol("phone")}</Label>
            <Input
              value={companyPhone}
              onChange={(e) => setCompanyPhone(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>{tCrm("website")}</Label>
            <Input
              value={companyWebsite}
              onChange={(e) => setCompanyWebsite(e.target.value)}
              placeholder={example("https://acme.com")}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="invoice-logo">{t("logo")}</Label>
          {logo && newLogo === undefined && (
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
              <img src={logo} alt={t("logo")} className="max-h-16 max-w-52 rounded border bg-white p-1" />
              <Button type="button" variant="outline" size="sm" onClick={() => setNewLogo(null)}>
                {tc("remove")}
              </Button>
            </div>
          )}
          <Input
            id="invoice-logo"
            ref={logoInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              setNewLogo(e.target.files?.[0]);
              clearError("logo");
            }}
            aria-invalid={!!errors.logo}
          />
          <p className="text-xs text-muted-foreground">{t("logoHelp")}</p>
          {errors.logo && <p className="text-xs text-destructive">{errors.logo}</p>}
        </div>
      </div>

      <div className="space-y-4 pt-4 border-t">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          {t("invoiceDefaults")}
        </h3>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>{t("baseCurrency")}</Label>
          <Select value={baseCurrency} onValueChange={setBaseCurrency}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencies.map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.code} - {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>{t("defaultDueDays")}</Label>
          <Input
            type="number"
            value={defaultDueDays}
            onChange={(e) => setDefaultDueDays(e.target.value)}
            min={1}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="reminderDays">{t("reminderDays")}</Label>
        <Input
          id="reminderDays"
          value={reminderDays}
          onChange={(e) => {
            setReminderDays(e.target.value);
            setErrors((prev) =>
              Object.fromEntries(Object.entries(prev).filter(([field]) => !isReminderField(field)))
            );
          }}
          placeholder="3, 7, 14"
          dir="ltr"
          aria-invalid={hasReminderError}
          aria-describedby="reminderDays-help"
        />
        <p
          id="reminderDays-help"
          className={cn("text-xs", hasReminderError ? "text-destructive" : "text-muted-foreground")}
        >
          {hasReminderError ? t("reminderDaysInvalid") : t("reminderDaysHelp")}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>{t("defaultSeries")}</Label>
          <Select value={defaultSeriesId} onValueChange={setDefaultSeriesId}>
            <SelectTrigger>
              <SelectValue placeholder={tForm("seriesPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              {series.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>{t("defaultTaxRate")}</Label>
          <Select value={defaultTaxRateId} onValueChange={setDefaultTaxRateId}>
            <SelectTrigger>
              <SelectValue placeholder={t("selectTaxRate")} />
            </SelectTrigger>
            <SelectContent>
              {taxRates.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} ({t.rate}%)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>{t("bankName")}</Label>
          <Input
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            placeholder={example("Komercni banka")}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("bankAccount")}</Label>
          <Input
            value={bankAccount}
            onChange={(e) => setBankAccount(e.target.value)}
            placeholder={example("123456789/0100")}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>{t("iban")}</Label>
          <Input
            value={iban}
            onChange={(e) => setIban(e.target.value)}
            placeholder={example("CZ6508000000192000145399")}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("swift")}</Label>
          <Input
            value={swift}
            onChange={(e) => setSwift(e.target.value)}
            placeholder={example("KOMBCZPP")}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label>{t("footerText")}</Label>
        <Textarea
          value={footerText}
          onChange={(e) => setFooterText(e.target.value)}
          placeholder={t("footerPlaceholder")}
          rows={3}
        />
      </div>

      </div>

      <Button onClick={handleSave} disabled={isPending}>
        {isPending ? tc("savingData") : t("save")}
      </Button>
    </div>
  );
}
