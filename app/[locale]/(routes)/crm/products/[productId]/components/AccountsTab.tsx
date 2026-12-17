"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Decimal } from "@prisma/client/runtime/client";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { formatInAppTimeZone } from "@/i18n/time-zone";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

interface Assignment {
  id: string;
  status: string;
  quantity: number;
  custom_price: number | null;
  start_date: string | Date | null;
  end_date: string | Date | null;
  renewal_date: string | Date | null;
  account: { id: string; name: string };
}

interface AccountsTabProps {
  assignments: Assignment[];
  productPrice: number;
  productCurrency: string;
}

const statusColor: Record<string, "default" | "secondary" | "destructive"> = {
  ACTIVE: "default",
  PENDING: "secondary",
  SUSPENDED: "destructive",
  CANCELLED: "destructive",
};

export function AccountsTab({
  assignments,
  productPrice,
  productCurrency,
}: AccountsTabProps) {
  const t = useTranslations("CrmProductDetail");
  const ta = useTranslations("CrmAccountDetail");
  const td = useTranslations("CrmDetail");
  const tf = useTranslations("CrmContractForm");
  const locale = intlLocale(appLocale(useLocale()));
  const formatDate = (date: string | Date | null | undefined) =>
    date ? formatInAppTimeZone(date, "YYYY-MM-DD") : "-";

  const formatPrice = (value: number | null) => {
    const amount = value ?? productPrice;
    return formatCurrency(new Decimal(amount.toString()), productCurrency, locale);
  };

  if (!assignments || assignments.length === 0) {
    return (
      <div className="py-10 text-center text-muted-foreground">
        {t("noAccounts")}
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{tf("account")}</TableHead>
          <TableHead>{td("status")}</TableHead>
          <TableHead className="text-end">{ta("colQty")}</TableHead>
          <TableHead className="text-end">{ta("colPrice")}</TableHead>
          <TableHead>{tf("startDate")}</TableHead>
          <TableHead>{tf("endDate")}</TableHead>
          <TableHead>{t("renewalDate")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {assignments.map((a) => (
          <TableRow key={a.id}>
            <TableCell>
              <Link
                href={`/crm/accounts/${a.account.id}`}
                className="underline hover:text-foreground"
              >
                {a.account.name}
              </Link>
            </TableCell>
            <TableCell>
              <Badge variant={statusColor[a.status] ?? "secondary"}>
                {ta(`status.${a.status}`)}
              </Badge>
            </TableCell>
            <TableCell className="text-end">{a.quantity}</TableCell>
            <TableCell className="text-end">
              {formatPrice(a.custom_price)}
            </TableCell>
            <TableCell>{formatDate(a.start_date)}</TableCell>
            <TableCell>{formatDate(a.end_date)}</TableCell>
            <TableCell>{formatDate(a.renewal_date)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
