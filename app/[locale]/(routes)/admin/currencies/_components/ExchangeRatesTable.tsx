"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { updateExchangeRate } from "../_actions/currencies";
import type { ExchangeRateValue } from "../_actions/currencies";

export function ExchangeRatesTable({
  rates,
  ecbEnabled,
}: {
  rates: ExchangeRateValue[];
  ecbEnabled: boolean;
}) {
  const t = useTranslations("AdminPage.currencies.rates");
  const tAdmin = useTranslations("AdminPage");
  const tCommon = useTranslations("Common");
  const tTable = useTranslations("DataTable");
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const handleSave = async (rate: ExchangeRateValue) => {
    try {
      await updateExchangeRate({
        fromCurrency: rate.fromCurrency,
        toCurrency: rate.toCurrency,
        rate: editValue,
      });
      toast.success(t("saved"));
      setEditing(null);
    } catch {
      toast.error(t("saveFailed"));
    }
  };

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("from")}</TableHead>
          <TableHead>{t("to")}</TableHead>
          <TableHead>{t("rate")}</TableHead>
          <TableHead>{t("source")}</TableHead>
          <TableHead>{t("updated")}</TableHead>
          <TableHead></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rates.map((r) => (
          <TableRow key={r.id}>
            <TableCell>{r.fromCurrency}</TableCell>
            <TableCell>{r.toCurrency}</TableCell>
            <TableCell>
              {editing === r.id ? (
                <Input value={editValue} onChange={(e) => setEditValue(e.target.value)} className="w-32" autoFocus />
              ) : (
                <code>{r.rate}</code>
              )}
            </TableCell>
            <TableCell>
              <Badge variant={r.source === "ECB" ? "default" : "secondary"}>{t(`sources.${r.source}`)}</Badge>
            </TableCell>
            <TableCell className="text-muted-foreground text-sm">
              {formatInAppTimeZone(r.updatedAt, "YYYY-MM-DD")}
            </TableCell>
            <TableCell>
              {editing === r.id ? (
                <div className="flex gap-1">
                  <Button size="sm" onClick={() => handleSave(r)}>{tAdmin("save")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{tCommon("cancel")}</Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => { setEditing(r.id); setEditValue(r.rate); }}
                  disabled={ecbEnabled && r.source === "ECB"}
                >
                  {tTable("actions.edit")}
                </Button>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
