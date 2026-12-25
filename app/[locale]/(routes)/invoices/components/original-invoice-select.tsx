"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getCreditableInvoices } from "@/actions/invoices/get-creditable-invoices";

interface OriginalInvoiceSelectProps {
  accountId: string;
  value: string;
  onChange: (id: string) => void;
  /** The one saved on the draft: it stays in the list, also when this user cannot read it */
  saved?: { id: string; number: string } | null;
}

/** The invoice a credit note corrects. Give it the customer as `key`, so that it never shows the invoices of another one. */
export function OriginalInvoiceSelect({ accountId, value, onChange, saved }: OriginalInvoiceSelectProps) {
  const t = useTranslations("InvoicesPage.form");
  // null: still loading or failed
  const [invoices, setInvoices] = useState<Awaited<ReturnType<typeof getCreditableInvoices>> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    getCreditableInvoices(accountId)
      .then((list) => { if (!cancelled) setInvoices(list); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [accountId]);

  const showSaved = saved && !invoices?.some((i) => i.id === saved.id);

  return (
    <div className="space-y-2">
      <Label htmlFor="original-invoice">{t("originalInvoice")}</Label>
      <Select value={value} onValueChange={(v) => onChange(v === "none" ? "" : v)} disabled={!accountId}>
        <SelectTrigger id="original-invoice">
          <SelectValue
            placeholder={t(invoices?.length === 0 ? "originalInvoiceEmpty" : "originalInvoicePlaceholder")}
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">-</SelectItem>
          {showSaved && <SelectItem value={saved.id}>{saved.number}</SelectItem>}
          {invoices?.map((i) => (
            <SelectItem key={i.id} value={i.id}>
              <bdi>{i.number}</bdi> · <bdi>{i.issueDate}</bdi>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("originalInvoiceLoadFailed")}
        </p>
      )}
    </div>
  );
}
