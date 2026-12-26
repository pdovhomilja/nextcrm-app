"use client";

import { useTranslations } from "next-intl";
import { Decimal } from "@prisma/client/runtime/client";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { PAYMENT_METHODS } from "./add-payment-dialog";
import { DeletePaymentButton } from "./delete-payment-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface Payment {
  id: string;
  paidAt: string;
  amount: string;
  method: string | null;
  reference: string | null;
  externalId?: string | null;
  note: string | null;
}

interface PaymentListProps {
  payments: Payment[];
  currency: string;
  locale: string;
  canDelete: boolean;
}

export function PaymentList({ payments, currency, locale, canDelete }: PaymentListProps) {
  const t = useTranslations("InvoicesPage");
  const td = useTranslations("InvoiceDetail");
  const methodText = (m: string | null) => {
    if (!m) return "-";
    const key = PAYMENT_METHODS[m as keyof typeof PAYMENT_METHODS];
    return key ? t(`payment.methods.${key}`) : m;
  };
  const fmt = (n: string) =>
    formatCurrency(new Decimal(n), currency || "CZK", intlLocale(appLocale(locale)));

  if (payments.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-4">
        {td("noPayments")}
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("payment.date")}</TableHead>
          <TableHead>{t("payment.amount")}</TableHead>
          <TableHead>{t("payment.method")}</TableHead>
          <TableHead>{t("payment.reference")}</TableHead>
          <TableHead>{t("payment.note")}</TableHead>
          {canDelete && <TableHead className="w-12" />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {payments.map((p) => (
          <TableRow key={p.id}>
            <TableCell>
              {formatInAppTimeZone(p.paidAt, "YYYY-MM-DD")}
            </TableCell>
            <TableCell className="font-mono">{fmt(p.amount)}</TableCell>
            <TableCell>{methodText(p.method)}</TableCell>
            <TableCell>{p.reference ?? p.externalId ?? "-"}</TableCell>
            <TableCell>{p.note ?? "-"}</TableCell>
            {canDelete && (
              <TableCell>
                <DeletePaymentButton
                  paymentId={p.id}
                  amount={fmt(p.amount)}
                  date={formatInAppTimeZone(p.paidAt, "YYYY-MM-DD")}
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
