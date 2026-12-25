"use client";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { needsExemptionReason, VAT_CATEGORIES, type VatCategory, type VatTreatment } from "@/lib/invoices/einvoice";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

/** "Exempt from VAT (E)": the name for people, the code as it stands in the e-invoice. */
export function useVatCategoryName() {
  const t = useTranslations("EInvoice");
  return (category: string) => `${t(`vatCategories.${category as VatCategory}`)} (${category})`;
}

export function EInvoiceField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="min-w-44 flex-1 space-y-1 text-xs font-medium text-muted-foreground">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** The VAT category, and its exemption reason where the category needs one. */
export function VatTreatmentFields({
  value,
  onChange,
  emptyLabel,
  taxRate,
}: {
  value: { [K in keyof VatTreatment]: string };
  onChange: (change: { [K in keyof VatTreatment]?: string }) => void;
  /** What the choice of no category is called */
  emptyLabel: string;
  /** Where a line takes the reason from when the user picks the category its tax rate has */
  taxRate?: VatTreatment;
}) {
  const t = useTranslations("EInvoice");
  const categoryName = useVatCategoryName();

  return (
    <div className="flex flex-wrap gap-2">
      <EInvoiceField label={t("vatCategory")}>
        <Select
          value={value.vatCategory || "none"}
          onValueChange={(v) =>
            onChange({
              vatCategory: v === "none" ? "" : v,
              exemptionReason: (v === taxRate?.vatCategory && taxRate.exemptionReason) || "",
              vatexCode: (v === taxRate?.vatCategory && taxRate.vatexCode) || "",
            })
          }
        >
          <SelectTrigger className="h-9 w-full text-xs text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{emptyLabel}</SelectItem>
            {VAT_CATEGORIES.map((category) => (
              <SelectItem key={category} value={category}>
                {categoryName(category)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </EInvoiceField>

      {needsExemptionReason(value.vatCategory) && (
        <>
          <EInvoiceField label={t("exemptionReason")}>
            <Input
              className="h-9 text-sm text-foreground"
              value={value.exemptionReason}
              onChange={(e) => onChange({ exemptionReason: e.target.value })}
            />
          </EInvoiceField>
          <EInvoiceField label={t("vatexCode")}>
            <Input
              className="h-9 text-sm text-foreground"
              maxLength={40}
              value={value.vatexCode}
              onChange={(e) => onChange({ vatexCode: e.target.value.trim().toUpperCase() })}
            />
          </EInvoiceField>
        </>
      )}
    </div>
  );
}

/** The VAT treatment of a line in small print, below its tax rate. */
export function VatTreatmentText({ vatCategory, exemptionReason, vatexCode }: VatTreatment) {
  const categoryName = useVatCategoryName();
  if (!vatCategory) return null;
  return (
    <div className="text-xs text-muted-foreground">
      {[categoryName(vatCategory), exemptionReason, vatexCode].filter(Boolean).join(" · ")}
    </div>
  );
}
