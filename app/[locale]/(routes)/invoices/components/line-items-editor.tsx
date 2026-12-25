"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { einvoiceInputs, UNIT_CODES, type VatTreatment } from "@/lib/invoices/einvoice";
import { EInvoiceField, useVatCategoryName, VatTreatmentFields } from "./vat-treatment";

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

export interface LineItemRow {
  productId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  taxRateId: string;
  unitCode: string;
  /** Empty: as on the tax rate */
  vatCategory: string;
  exemptionReason: string;
  vatexCode: string;
}

interface LineItemsEditorProps {
  items: LineItemRow[];
  onChange: (items: LineItemRow[]) => void;
  products: Product[];
  taxRates: TaxRate[];
  labels?: {
    product?: string;
    description?: string;
    quantity?: string;
    unitPrice?: string;
    discount?: string;
    taxRate?: string;
    total?: string;
    addLine?: string;
  };
}

function computeLineTotal(
  qty: number,
  price: number,
  discount: number,
  taxRate: number
) {
  const gross = qty * price;
  const disc = (gross * discount) / 100;
  const sub = gross - disc;
  const vat = (sub * taxRate) / 100;
  return Math.round((sub + vat) * 100) / 100;
}

export function LineItemsEditor({
  items,
  onChange,
  products,
  taxRates,
  labels,
}: LineItemsEditorProps) {
  const t = useTranslations("InvoicesPage");
  const tEInvoice = useTranslations("EInvoice");
  const categoryName = useVatCategoryName();
  const locale = useLocale();
  const percent = (rate: string) => (parseFloat(rate) / 100).toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 });
  const updateItem = (index: number, patch: Partial<LineItemRow>) => {
    const next = items.map((item, i) =>
      i === index ? { ...item, ...patch } : item
    );
    onChange(next);
  };

  const removeItem = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };

  const addItem = () => {
    onChange([
      ...items,
      {
        productId: "",
        description: "",
        quantity: 1,
        unitPrice: 0,
        discountPercent: 0,
        taxRateId: "",
        ...einvoiceInputs(),
      },
    ]);
  };

  const handleProductSelect = (index: number, productId: string) => {
    const product = products.find((p) => p.id === productId);
    const { productId: previousId, unitCode } = items[index];
    // A unit the user chose stays; one that came with the previous product goes with it
    const fromPrevious = unitCode === products.find((p) => p.id === previousId)?.unit_code;
    updateItem(index, {
      productId,
      unitCode: unitCode && !fromPrevious ? unitCode : (product?.unit_code ?? ""),
      description: product?.name ?? items[index].description,
    });
  };

  const handleTaxRateSelect = (index: number, taxRateId: string) => {
    const item = items[index];
    const previous = einvoiceInputs(taxRates.find((tr) => tr.id === item.taxRateId));
    // A VAT treatment the user chose stays; one that is the same as on the previous rate goes with it
    const fromPrevious =
      item.vatCategory === previous.vatCategory &&
      item.exemptionReason === previous.exemptionReason &&
      item.vatexCode === previous.vatexCode;
    updateItem(index, {
      taxRateId,
      ...(fromPrevious && { vatCategory: "", exemptionReason: "", vatexCode: "" }),
    });
  };

  const getTaxRateValue = (taxRateId: string) => {
    const tr = taxRates.find((t) => t.id === taxRateId);
    return tr ? parseFloat(tr.rate) : 0;
  };

  const l = labels ?? {};

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_2fr_80px_100px_80px_120px_80px_40px] gap-2 text-xs font-medium text-muted-foreground">
        <span>{l.product ?? t("form.product")}</span>
        <span>{l.description ?? t("form.description")}</span>
        <span>{l.quantity ?? t("form.quantity")}</span>
        <span>{l.unitPrice ?? t("form.unitPrice")}</span>
        <span>{l.discount ?? t("form.discount")}</span>
        <span>{l.taxRate ?? t("form.taxRate")}</span>
        <span>{l.total ?? t("form.total")}</span>
        <span />
      </div>

      {items.map((item, index) => {
        const lineTotal = computeLineTotal(
          item.quantity,
          item.unitPrice,
          item.discountPercent,
          getTaxRateValue(item.taxRateId)
        );

        const taxRate = taxRates.find((tr) => tr.id === item.taxRateId);

        return (
          <div
            key={index}
            className="grid grid-cols-[1fr_2fr_80px_100px_80px_120px_80px_40px] gap-2 items-center"
          >
            <Select
              value={item.productId || "none"}
              onValueChange={(v) =>
                handleProductSelect(index, v === "none" ? "" : v)
              }
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder={t("form.productPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">-</SelectItem>
                {products.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Input
              className="h-9 text-sm"
              value={item.description}
              onChange={(e) =>
                updateItem(index, { description: e.target.value })
              }
              placeholder={t("form.description")}
            />

            <Input
              className="h-9 text-sm"
              type="number"
              min={0}
              step="0.01"
              value={item.quantity}
              onChange={(e) =>
                updateItem(index, {
                  quantity: parseFloat(e.target.value) || 0,
                })
              }
            />

            <Input
              className="h-9 text-sm"
              type="number"
              min={0}
              step="0.01"
              value={item.unitPrice}
              onChange={(e) =>
                updateItem(index, {
                  unitPrice: parseFloat(e.target.value) || 0,
                })
              }
            />

            <Input
              className="h-9 text-sm"
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={item.discountPercent}
              onChange={(e) =>
                updateItem(index, {
                  discountPercent: parseFloat(e.target.value) || 0,
                })
              }
            />

            <Select
              value={item.taxRateId || "none"}
              onValueChange={(v) => handleTaxRateSelect(index, v === "none" ? "" : v)}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder={t("form.taxPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("form.noTax")}</SelectItem>
                {taxRates.map((tr) => (
                  <SelectItem key={tr.id} value={tr.id}>
                    {tr.name} ({percent(tr.rate)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <span className="text-sm font-mono text-end">
              {lineTotal.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => removeItem(index)}
              disabled={items.length <= 1}
            >
              <Trash2 className="h-4 w-4" />
            </Button>

            <div className="col-span-full mb-3 grid grid-cols-[11rem_1fr] gap-2">
              <EInvoiceField label={tEInvoice("unit")}>
                <Select
                  value={item.unitCode || "none"}
                  onValueChange={(v) =>
                    updateItem(index, { unitCode: v === "none" ? "" : v })
                  }
                >
                  <SelectTrigger className="h-9 w-full text-xs text-foreground">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-</SelectItem>
                    {UNIT_CODES.map((code) => (
                      <SelectItem key={code} value={code}>
                        {tEInvoice(`units.${code}`)} ({code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </EInvoiceField>
              <VatTreatmentFields
                value={item}
                onChange={(change) => updateItem(index, change)}
                taxRate={taxRate}
                emptyLabel={
                  !item.taxRateId
                    ? tEInvoice("noCategory")
                    : taxRate?.vatCategory
                      ? `${tEInvoice("fromTaxRate")}: ${categoryName(taxRate.vatCategory)}`
                      : tEInvoice("fromTaxRate")
                }
              />
            </div>
          </div>
        );
      })}

      <Button type="button" variant="outline" size="sm" onClick={addItem}>
        + {l.addLine ?? t("form.addLine")}
      </Button>
    </div>
  );
}
