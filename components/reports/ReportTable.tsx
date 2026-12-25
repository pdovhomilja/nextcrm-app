"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChartDataPoint } from "@/actions/reports/types";
import { useLocale, useTranslations } from "next-intl";

type ReportTableProps = {
  data: ChartDataPoint[];
  titleKey: string;
  nameColumnKey?: string;
  valueColumnKey?: string;
  note?: string;
};

export function ReportTable({ data, titleKey, nameColumnKey = "name", valueColumnKey = "value", note }: ReportTableProps) {
  const t = useTranslations("ReportsPage.charts");
  const locale = useLocale();
  const [sortAsc, setSortAsc] = useState(false);

  const sorted = [...data].sort((a, b) => sortAsc ? a.Number - b.Number : b.Number - a.Number);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t(titleKey)}</CardTitle>
        {note && <CardDescription>{note}</CardDescription>}
      </CardHeader>
      <CardContent>
      <table className="w-full">
        <thead>
          <tr className="border-b">
            <th className="text-start py-2 text-sm text-muted-foreground">{t(nameColumnKey)}</th>
            <th className="text-end py-2">
              <Button variant="ghost" size="sm" onClick={() => setSortAsc(!sortAsc)}>
                {t(valueColumnKey)}
                <ArrowUpDown className="ms-1 h-3 w-3" />
              </Button>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.name} className="border-b last:border-0">
              <td className="py-2 text-sm">{row.name}</td>
              <td className="py-2 text-sm text-end">{row.Number.toLocaleString(locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </CardContent>
    </Card>
  );
}
