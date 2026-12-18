"use client";

import { useRouter } from "next/navigation";
import { listErrorText } from "@/lib/list-action-error";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { Decimal } from "@prisma/client/runtime/client";
import { Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface LineItemData {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  quantity: number;
  unit_price: number;
  discount_type: "PERCENTAGE" | "FIXED";
  discount_value: number;
  line_total: number;
  currency: string;
  sort_order: number;
  productId: string | null;
}

interface LineItemsTableProps {
  items: LineItemData[];
  currency: string;
  onRemove: (id: string) => Promise<any>;
  onEdit: (item: LineItemData) => void;
}

const LineItemsTable = ({
  items,
  currency,
  onRemove,
  onEdit,
}: LineItemsTableProps) => {
  const router = useRouter();
  const t = useTranslations("CrmLineItemsTable");
  const tTable = useTranslations("DataTable");
  const tf = useTranslations("CrmLineItemForm");
  const ti = useTranslations("InvoicesPage");
  const to = useTranslations("OrdersPage");
  const locale = useLocale();
  const formatPrice = (amount: number, curr: string) =>
    formatCurrency(new Decimal(amount), curr, intlLocale(appLocale(locale)));

  const handleRemove = async (id: string) => {
    const result = await onRemove(id);
    if (result?.error) {
      toast.error(listErrorText(tTable, result.error));
    } else {
      toast.success(t("removed"));
      router.refresh();
    }
  };

  if (!items || items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-4">
        {t("empty")}
      </p>
    );
  }

  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">#</TableHead>
          <TableHead>{t("product")}</TableHead>
          <TableHead className="w-16 text-end">{t("qty")}</TableHead>
          <TableHead className="w-28 text-end">{tf("unitPrice")}</TableHead>
          <TableHead className="w-28 text-end">{ti("totals.discount")}</TableHead>
          <TableHead className="w-28 text-end">{to("lineTotal")}</TableHead>
          <TableHead className="w-20"></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, index) => (
          <TableRow key={item.id}>
            <TableCell className="text-muted-foreground">
              {index + 1}
            </TableCell>
            <TableCell>
              <div className="font-medium">{item.name}</div>
              {item.sku && (
                <div className="text-xs text-muted-foreground">{item.sku}</div>
              )}
            </TableCell>
            <TableCell className="text-end">{item.quantity}</TableCell>
            <TableCell className="text-end">
              {formatPrice(item.unit_price, item.currency || currency)}
            </TableCell>
            <TableCell className="text-end">
              {item.discount_type === "PERCENTAGE" && item.discount_value > 0
                ? `${item.discount_value}%`
                : item.discount_type === "FIXED" && item.discount_value > 0
                  ? formatPrice(item.discount_value, item.currency || currency)
                  : "-"}
            </TableCell>
            <TableCell className="text-end font-bold">
              {formatPrice(item.line_total, item.currency || currency)}
            </TableCell>
            <TableCell>
              <div className="flex gap-1 justify-end">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label={t("edit")}
                  onClick={() => onEdit(item)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-destructive"
                  aria-label={t("remove")}
                  onClick={() => handleRemove(item.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={5} className="text-end font-semibold">
            {ti("totals.subtotal")}
          </TableCell>
          <TableCell className="text-end font-bold">
            {formatPrice(subtotal, currency)}
          </TableCell>
          <TableCell />
        </TableRow>
      </TableFooter>
    </Table>
  );
};

export default LineItemsTable;
