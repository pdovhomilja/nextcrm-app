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
import { LineItemsEditor, LineItemRow } from "./line-items-editor";
import { einvoiceFields, einvoiceInputs, VATEX_CODE, type VatTreatment } from "@/lib/invoices/einvoice";
import { OriginalInvoiceSelect } from "./original-invoice-select";
import { TotalsPanel } from "./totals-panel";
import { AccountSearchCombobox } from "@/components/ui/account-search-combobox";
import { INVOICE_TYPES } from "@/types/invoice";
import {
  PDF_LANGUAGES,
  pdfLanguageForCountry,
  type PdfLanguage,
} from "@/lib/invoices/pdf/i18n";
import { getAccountById } from "@/actions/crm/accounts/get-account-by-id";
import { createInvoice } from "@/actions/invoices/create-invoice";
import { updateInvoice } from "@/actions/invoices/update-invoice";
import { formatInAppTimeZone } from "@/i18n/time-zone";

interface Product {
  id: string;
  name: string;
  unit_code: string | null;
}

interface TaxRate extends VatTreatment {
  id: string;
  name: string;
  rate: string;
}

interface Series {
  id: string;
  name: string;
}

interface Currency {
  code: string;
  name: string;
}

interface Settings {
  baseCurrency: string;
  defaultSeriesId: string | null;
  defaultTaxRateId: string | null;
  defaultDueDays: number;
  bankName: string | null;
  iban: string | null;
  swift: string | null;
}

interface InvoiceFormProps {
  products: Product[];
  taxRates: TaxRate[];
  series: Series[];
  currencies: Currency[];
  settings: Settings | null;
  labels?: Record<string, string>;
  /** Existing invoice data for edit mode */
  initialData?: {
    id: string;
    type: string;
    accountId: string;
    seriesId: string | null;
    currency: string;
    dueDate: string | null;
    bankName: string | null;
    iban: string | null;
    swift: string | null;
    variableSymbol: string | null;
    publicNotes: string | null;
    internalNotes: string | null;
    pdfLanguage: PdfLanguage | null;
    originalInvoice: { id: string; number: string } | null;
    accountCountry: string | null;
    lineItems: Array<VatTreatment & {
      productId: string | null;
      description: string;
      quantity: string;
      unitPrice: string;
      discountPercent: string;
      taxRateId: string | null;
      unitCode: string | null;
    }>;
  };
}

export function InvoiceForm({
  products,
  taxRates,
  series,
  currencies,
  settings,
  labels,
  initialData,
}: InvoiceFormProps) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("InvoicesPage");
  const tEInvoice = useTranslations("EInvoice");
  const [saving, setSaving] = useState(false);
  const isEdit = !!initialData;

  const [type, setType] = useState(initialData?.type ?? "INVOICE");
  const [accountId, setAccountId] = useState(initialData?.accountId ?? "");
  const [originalInvoiceId, setOriginalInvoiceId] = useState(initialData?.originalInvoice?.id ?? "");
  const [countries, setCountries] = useState<Record<string, string | null>>(
    initialData ? { [initialData.accountId]: initialData.accountCountry } : {}
  );
  // null until the user picks one: the language then follows the customer's country
  const [pdfLanguage, setPdfLanguage] = useState<PdfLanguage | null>(
    initialData?.pdfLanguage ?? null
  );
  const customerLanguage = pdfLanguageForCountry(countries[accountId]);
  const [seriesId, setSeriesId] = useState(
    initialData?.seriesId ?? settings?.defaultSeriesId ?? ""
  );
  const [currency, setCurrency] = useState(
    initialData?.currency ?? settings?.baseCurrency ?? "CZK"
  );
  const [dueDate, setDueDate] = useState(() => {
    if (initialData?.dueDate) {
      return new Date(initialData.dueDate).toISOString().split("T")[0];
    }
    if (settings?.defaultDueDays) {
      const d = new Date(formatInAppTimeZone(new Date(), "YYYY-MM-DD") + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() + settings.defaultDueDays);
      return d.toISOString().split("T")[0];
    }
    return "";
  });
  const bank = initialData?.iban ? initialData : settings; // as on the PDF
  const [bankName, setBankName] = useState(bank?.bankName ?? "");
  const [iban, setIban] = useState(bank?.iban ?? "");
  const [swift, setSwift] = useState(bank?.swift ?? "");
  const [variableSymbol, setVariableSymbol] = useState(
    initialData?.variableSymbol ?? ""
  );
  const [publicNotes, setPublicNotes] = useState(
    initialData?.publicNotes ?? ""
  );
  const [internalNotes, setInternalNotes] = useState(
    initialData?.internalNotes ?? ""
  );

  const defaultTaxRateId = settings?.defaultTaxRateId ?? "";

  const [lineItems, setLineItems] = useState<LineItemRow[]>(() => {
    if (initialData?.lineItems?.length) {
      return initialData.lineItems.map((li) => ({
        productId: li.productId ?? "",
        description: li.description,
        quantity: parseFloat(li.quantity) || 1,
        unitPrice: parseFloat(li.unitPrice) || 0,
        discountPercent: parseFloat(li.discountPercent) || 0,
        taxRateId: li.taxRateId ?? "",
        ...einvoiceInputs(li),
      }));
    }
    return [
      {
        productId: "",
        description: "",
        quantity: 1,
        unitPrice: 0,
        discountPercent: 0,
        taxRateId: defaultTaxRateId,
        ...einvoiceInputs(),
      },
    ];
  });

  const getTaxRateValue = (taxRateId: string) => {
    const tr = taxRates.find((t) => t.id === taxRateId);
    return tr ? parseFloat(tr.rate) : 0;
  };

  const totalsInput = lineItems.map((li) => ({
    quantity: li.quantity,
    unitPrice: li.unitPrice,
    discountPercent: li.discountPercent,
    taxRate: getTaxRateValue(li.taxRateId),
  }));

  const handleAccountChange = async (id: string) => {
    setAccountId(id);
    setOriginalInvoiceId("");
    if (!id) return;
    // Without an answer the form shows English; issuing reads the country again
    const account = await getAccountById(id).catch(() => null);
    if (account) setCountries((prev) => ({ ...prev, [id]: account.billing_country }));
  };

  const handleTypeChange = (value: string) => {
    setType(value);
    setOriginalInvoiceId("");
  };

  const handleSubmit = async () => {
    if (!accountId) {
      toast.error(t("form.accountRequired"));
      return;
    }
    if (lineItems.length === 0 || !lineItems.some((l) => l.description)) {
      toast.error(t("form.lineItemRequired"));
      return;
    }
    if (lineItems.some((l) => l.vatexCode && !VATEX_CODE.test(l.vatexCode))) {
      toast.error(tEInvoice("vatexInvalid"));
      return;
    }

    setSaving(true);
    try {
      const body = {
        type,
        accountId,
        seriesId: seriesId || null,
        currency,
        dueDate: dueDate ? new Date(dueDate).toISOString() : null,
        bankName: bankName || null,
        iban: iban || null,
        swift: swift || null,
        variableSymbol: variableSymbol || null,
        publicNotes: publicNotes || null,
        internalNotes: internalNotes || null,
        pdfLanguage,
        originalInvoiceId: originalInvoiceId || null,
        lineItems: lineItems
          .filter((l) => l.description)
          .map((l, i) => ({
            position: i,
            productId: l.productId || null,
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPercent: l.discountPercent,
            taxRateId: l.taxRateId || null,
            ...einvoiceFields(l),
          })),
      };

      const result = isEdit
        ? await updateInvoice(initialData.id, body)
        : await createInvoice(body);

      if ("error" in result) {
        toast.error(t(result.error === "ORIGINAL_NOT_AVAILABLE" ? "form.originalInvoiceGone" : "notDraft"));
        return;
      }
      toast.success(isEdit ? t("form.updated") : t("form.created"));
      router.push(`/invoices/${result.id}`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("form.saveFailed")
      );
    } finally {
      setSaving(false);
    }
  };

  const l = labels ?? {};

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6">
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{l.type ?? t("form.type")}</Label>
            <Select value={type} onValueChange={handleTypeChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVOICE_TYPES.map((it) => (
                  <SelectItem key={it} value={it}>
                    {t(`types.${it}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>{l.account ?? t("form.account")}</Label>
            <AccountSearchCombobox
              value={accountId}
              onChange={handleAccountChange}
              placeholder={t("form.accountPlaceholder")}
            />
          </div>

          {type === "CREDIT_NOTE" && (
            <OriginalInvoiceSelect
              key={accountId}
              accountId={accountId}
              value={originalInvoiceId}
              onChange={setOriginalInvoiceId}
              saved={accountId === initialData?.accountId ? initialData.originalInvoice : null}
            />
          )}

          <div className="space-y-2">
            <Label>{l.series ?? t("form.series")}</Label>
            <Select
              value={seriesId || "none"}
              onValueChange={(v) => setSeriesId(v === "none" ? "" : v)}
            >
              <SelectTrigger>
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
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{l.currency ?? t("form.currency")}</Label>
            <Select value={currency} onValueChange={setCurrency}>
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
            <Label>{l.dueDate ?? t("form.dueDate")}</Label>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>{l.variableSymbol ?? t("form.variableSymbol")}</Label>
            <Input
              value={variableSymbol}
              onChange={(e) => setVariableSymbol(e.target.value)}
              placeholder={t("form.variableSymbolPlaceholder")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="pdf-language">{t("form.pdfLanguage")}</Label>
            {/* The customer's language is a placeholder, so that picking it counts as a choice */}
            <Select
              value={pdfLanguage ?? ""}
              onValueChange={(v) => setPdfLanguage(v as PdfLanguage)}
            >
              <SelectTrigger id="pdf-language" className="data-[placeholder]:text-foreground">
                <SelectValue placeholder={t(`pdfLanguages.${customerLanguage}`)} />
              </SelectTrigger>
              <SelectContent>
                {PDF_LANGUAGES.map((code) => (
                  <SelectItem key={code} value={code}>
                    {t(`pdfLanguages.${code}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label>{l.bankName ?? t("form.bankName")}</Label>
            <Input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>{l.iban ?? t("form.iban")}</Label>
            <Input
              value={iban}
              onChange={(e) => setIban(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>{l.swift ?? t("form.swift")}</Label>
            <Input
              value={swift}
              onChange={(e) => setSwift(e.target.value)}
            />
          </div>
        </div>

        <div>
          <Label className="mb-3 block">
            {l.lineItems ?? t("form.lineItems")}
          </Label>
          <LineItemsEditor
            items={lineItems}
            onChange={setLineItems}
            products={products}
            taxRates={taxRates}
            labels={{
              product: l.product,
              description: l.description,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              discount: l.discount,
              taxRate: l.taxRate,
              total: l.total,
              addLine: l.addLine,
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>{l.publicNotes ?? t("form.publicNotes")}</Label>
            <Textarea
              value={publicNotes}
              onChange={(e) => setPublicNotes(e.target.value)}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label>{l.internalNotes ?? t("form.internalNotes")}</Label>
            <Textarea
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              rows={3}
            />
          </div>
        </div>

        <div className="flex gap-3">
          <Button onClick={handleSubmit} disabled={saving}>
            {saving
              ? t("form.saving")
              : isEdit
                ? t("form.updateDraft")
                : (l.save ?? t("form.save"))}
          </Button>
          <Button
            variant="outline"
            onClick={() => router.back()}
            disabled={saving}
          >
            {t("form.cancel")}
          </Button>
        </div>
      </div>

      <div className="space-y-4">
        <TotalsPanel lineItems={totalsInput} currency={currency} locale={locale} />
      </div>
    </div>
  );
}
