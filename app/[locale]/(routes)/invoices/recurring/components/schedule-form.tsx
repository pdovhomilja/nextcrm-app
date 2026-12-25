"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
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
import { AccountSearchCombobox } from "@/components/ui/account-search-combobox";
import { isolate } from "@/i18n/isolate";
import { createInvoiceSchedule, updateInvoiceSchedule } from "@/actions/invoices/invoice-schedules";
import {
  addDays,
  appToday,
  missedDates,
  nextScheduleDate,
  SCHEDULE_FREQUENCIES,
  type ScheduleFrequency,
  type ScheduleRule,
} from "@/lib/invoices/schedule-dates";
import { einvoiceFields, einvoiceInputs, VATEX_CODE, type VatTreatment } from "@/lib/invoices/einvoice";
import { LineItemsEditor, type LineItemRow } from "../../components/line-items-editor";
import { TotalsPanel } from "../../components/totals-panel";

interface ScheduleFormProps {
  products: { id: string; name: string; unit_code: string | null }[];
  taxRates: ({ id: string; name: string; rate: string } & VatTreatment)[];
  series: { id: string; name: string }[];
  currencies: { code: string; name: string }[];
  settings: { baseCurrency: string; defaultSeriesId: string | null; defaultTaxRateId: string | null } | null;
  initialData?: {
    id: string;
    /** It has invoices already, so the frequency and the start date stay */
    datesFixed: boolean;
    /** The date it waits at, in the past if dates were missed. None if it is paused or has ended */
    nextDate: string | null;
    accountId: string;
    seriesId: string | null;
    currency: string;
    frequency: ScheduleFrequency;
    startDate: string;
    endDate: string;
    publicNotes: string;
    internalNotes: string;
    lineItems: LineItemRow[];
  };
}

/** The first dates that will get an invoice, so that a start on the 31st or in the past holds no surprise. */
function firstDates(rule: ScheduleRule, from: Date): Date[] {
  const dates: Date[] = [];
  if (!(rule.startDate.getUTCFullYear() >= 2000)) return dates; // empty, or a year still being typed
  let next = nextScheduleDate(rule, from);
  while (next && dates.length < 3) {
    dates.push(next);
    next = nextScheduleDate(rule, addDays(next, 1));
  }
  return dates;
}

export function ScheduleForm({ products, taxRates, series, currencies, settings, initialData }: ScheduleFormProps) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("InvoicesPage");
  const tEInvoice = useTranslations("EInvoice");
  const [saving, setSaving] = useState(false);
  const [accountId, setAccountId] = useState(initialData?.accountId ?? "");
  const [seriesId, setSeriesId] = useState((initialData ? initialData.seriesId : settings?.defaultSeriesId) ?? "");
  const [currency, setCurrency] = useState(initialData?.currency ?? settings?.baseCurrency ?? "CZK");
  const [frequency, setFrequency] = useState<ScheduleFrequency>(initialData?.frequency ?? "MONTHLY");
  const [startDate, setStartDate] = useState(
    () => initialData?.startDate ?? appToday(new Date()).toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState(initialData?.endDate ?? "");
  const [publicNotes, setPublicNotes] = useState(initialData?.publicNotes ?? "");
  const [internalNotes, setInternalNotes] = useState(initialData?.internalNotes ?? "");
  const [lineItems, setLineItems] = useState<LineItemRow[]>(
    initialData?.lineItems ?? [
      {
        productId: "",
        description: "",
        quantity: 1,
        unitPrice: 0,
        discountPercent: 0,
        taxRateId: settings?.defaultTaxRateId ?? "",
        ...einvoiceInputs(),
      },
    ]
  );

  const [skipMissed, setSkipMissed] = useState(false);

  const day = (date: Date) => date.toLocaleDateString(locale, { timeZone: "UTC" });
  const today = appToday(new Date());
  const rule = {
    frequency,
    startDate: new Date(startDate), // a date without a time is UTC midnight
    endDate: endDate ? new Date(endDate) : null,
  };
  const sameRhythm = frequency === initialData?.frequency && startDate === initialData.startDate;
  // With another rhythm it starts from today, so there is nothing to ask
  const missed = sameRhythm && initialData.nextDate ? missedDates(rule, new Date(initialData.nextDate), today) : [];
  const nextAfterSkip = missed.length > 0 ? nextScheduleDate(rule, today) : null;
  const datesFixed = initialData?.datesFixed ?? false;
  const dates = datesFixed ? [] : firstDates(rule, skipMissed ? today : (missed[0] ?? today));

  const handleSubmit = async () => {
    const lines = lineItems.filter((line) => line.description);
    if (!accountId) {
      toast.error(t("form.accountRequired"));
      return;
    }
    if (lines.length === 0) {
      toast.error(t("form.lineItemRequired"));
      return;
    }
    if (lines.some((line) => line.vatexCode && !VATEX_CODE.test(line.vatexCode))) {
      toast.error(tEInvoice("vatexInvalid"));
      return;
    }
    if (!startDate || (endDate && endDate < startDate)) {
      toast.error(t("recurring.datesInvalid"));
      return;
    }

    setSaving(true);
    try {
      const body = {
        seriesId: seriesId || null,
        currency,
        frequency,
        startDate,
        endDate: endDate || null,
        publicNotes: publicNotes || null,
        internalNotes: internalNotes || null,
        lineItems: lines.map((line, position) => ({
          ...line,
          position,
          productId: line.productId || null,
          taxRateId: line.taxRateId || null,
          ...einvoiceFields(line),
        })),
      };
      const result = initialData
        ? await updateInvoiceSchedule(initialData.id, { ...body, skipMissed, formDay: today.toISOString().slice(0, 10) })
        : await createInvoiceSchedule({ ...body, accountId });

      if ("error" in result) {
        toast.error(t(result.error === "NO_DATES" ? "recurring.noDates" : "recurring.datesFixed"));
        return;
      }
      toast.success(t("recurring.saved"));
      router.push(`/invoices/recurring/${result.id}`);
      router.refresh();
    } catch {
      toast.error(t("recurring.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{t("form.account")}</Label>
            <AccountSearchCombobox
              value={accountId}
              onChange={setAccountId}
              placeholder={t("form.accountPlaceholder")}
              disabled={!!initialData}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="schedule-series">{t("form.series")}</Label>
            <Select value={seriesId || "none"} onValueChange={(v) => setSeriesId(v === "none" ? "" : v)}>
              <SelectTrigger id="schedule-series">
                <SelectValue placeholder={t("form.seriesPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">-</SelectItem>
                {series.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="schedule-currency">{t("form.currency")}</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger id="schedule-currency">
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
            <Label htmlFor="schedule-frequency">{t("recurring.frequency")}</Label>
            <Select
              value={frequency}
              onValueChange={(v) => setFrequency(v as ScheduleFrequency)}
              disabled={datesFixed}
            >
              <SelectTrigger id="schedule-frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SCHEDULE_FREQUENCIES.map((f) => (
                  <SelectItem key={f} value={f}>
                    {t(`recurring.frequencies.${f}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="schedule-start">{t("recurring.startDate")}</Label>
            <Input
              id="schedule-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              disabled={datesFixed}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="schedule-end">{t("recurring.endDate")}</Label>
            <Input id="schedule-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>

        <p className="text-sm text-muted-foreground">
          {datesFixed
            ? t("recurring.datesFixed")
            : dates.length > 0
              ? t("recurring.firstDates", {
                  dates: dates.map(day).join(" · "),
                })
              : t("recurring.noDates")}
        </p>

        {missed.length > 0 && (
          <fieldset className="space-y-3 rounded-md border p-4 text-sm">
            <legend className="px-1 font-medium">{t("recurring.missed.title")}</legend>
            <p>{isolate(t("recurring.missed.count", { count: missed.length, from: day(missed[0]) }), day(missed[0]))}</p>
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="schedule-missed"
                className="mt-1"
                checked={!skipMissed}
                onChange={() => setSkipMissed(false)}
              />
              <span>{t("recurring.missed.create")}</span>
            </label>
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="schedule-missed"
                className="mt-1"
                checked={skipMissed}
                onChange={() => setSkipMissed(true)}
              />
              <span>
                {nextAfterSkip
                  ? isolate(t("recurring.missed.skip", { date: day(nextAfterSkip) }), day(nextAfterSkip))
                  : t("recurring.missed.skipAndEnd")}
              </span>
            </label>
          </fieldset>
        )}

        <div>
          <Label className="mb-3 block">{t("form.lineItems")}</Label>
          <LineItemsEditor items={lineItems} onChange={setLineItems} products={products} taxRates={taxRates} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="schedule-public-notes">{t("form.publicNotes")}</Label>
            <Textarea
              id="schedule-public-notes"
              value={publicNotes}
              onChange={(e) => setPublicNotes(e.target.value)}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="schedule-internal-notes">{t("form.internalNotes")}</Label>
            <Textarea
              id="schedule-internal-notes"
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              rows={3}
            />
          </div>
        </div>

        <div className="flex gap-3">
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? t("form.saving") : t("recurring.save")}
          </Button>
          <Button variant="outline" onClick={() => router.back()} disabled={saving}>
            {t("form.cancel")}
          </Button>
        </div>
      </div>

      <TotalsPanel
        lineItems={lineItems.map((line) => ({
          ...line,
          taxRate: Number(taxRates.find((taxRate) => taxRate.id === line.taxRateId)?.rate ?? 0),
        }))}
        currency={currency}
        locale={locale}
      />
    </div>
  );
}
