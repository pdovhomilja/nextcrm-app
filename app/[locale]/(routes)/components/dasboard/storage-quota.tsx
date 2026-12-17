"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Database } from "lucide-react";
import { useTranslations } from "next-intl";
import { isolate } from "@/i18n/isolate";

const QUOTA_MB = 2000;

// Single KPI card in the demo dashboard with sample inputs
export default function StorageQuota({
  actual,
  title,
}: {
  actual: number;
  title: string;
}) {
  const t = useTranslations("DashboardPage");
  const percent = parseFloat((100 * (actual / QUOTA_MB)).toFixed(2));

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Database className="w-4 h-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-medium">{isolate(t("storageActual", { actual }), String(actual))}</div>
        <div className="flex justify-between mt-4">
          <p className="truncate text-sm text-muted-foreground">
            {isolate(t("storageUsage", { percent, actual }), `${percent}`, `${actual}`)}
          </p>
          <p className="text-sm text-muted-foreground">{isolate(t("storageLimit", { limit: QUOTA_MB }), String(QUOTA_MB))}</p>
        </div>
        <div className="mt-2 h-2 w-full rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-orange-500"
            style={{ width: `${Math.min(percent, 100)}%` }}
          />
        </div>
      </CardContent>
    </Card>
  );
}
