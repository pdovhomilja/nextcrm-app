"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { toast } from "sonner";
import { FileCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { exportInvoicesUbl } from "@/actions/invoices/export-invoices-ubl";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { downloadBlob } from "@/lib/spreadsheet/export-targets";
import { IssuedInvoiceHint, UblProblems } from "./ubl-problems";

/** The first and the last day of the previous month, the one that is usually handed over. */
function lastMonth() {
  const [year, month] = formatInAppTimeZone(new Date(), "YYYY-MM").split("-").map(Number);
  const day = (date: number) => new Date(date).toISOString().slice(0, 10);
  return { from: day(Date.UTC(year, month - 2, 1)), to: day(Date.UTC(year, month - 1, 0)) };
}

export function ExportUblDialog() {
  const t = useTranslations("EInvoice.export");
  const [range, setRange] = useState(lastMonth);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ exported: number; leftOut: Awaited<ReturnType<typeof exportInvoicesUbl>>["leftOut"] } | null>(null);

  const change = (dates: Partial<typeof range>) => {
    setRange({ ...range, ...dates });
    setResult(null);
  };

  const handleExport = async () => {
    setLoading(true);
    setResult(null);
    try {
      const { zip, ...rest } = await exportInvoicesUbl(range);
      if (zip) {
        const bytes = Uint8Array.from(atob(zip), (char) => char.charCodeAt(0));
        downloadBlob(new Blob([bytes], { type: "application/zip" }), `invoices-ubl-${range.from}-${range.to}.zip`);
      }
      setResult(rest);
    } catch {
      toast.error(t("failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog onOpenChange={() => setResult(null)}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileCode className="me-2 h-4 w-4" />
          {t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("button")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="ubl-from">{t("from")}</Label>
            <Input id="ubl-from" type="date" value={range.from} onChange={(e) => change({ from: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ubl-to">{t("to")}</Label>
            <Input id="ubl-to" type="date" value={range.to} onChange={(e) => change({ to: e.target.value })} />
          </div>
        </div>
        <Button onClick={handleExport} disabled={loading || !range.from || !range.to || range.from > range.to}>
          {t("submit")}
        </Button>
        {result && (
          <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm" role="status">
            {result.exported === 0 && result.leftOut.length === 0 ? (
              <p>{t("empty")}</p>
            ) : (
              <p>{t("files", { count: result.exported })}</p>
            )}
            {result.leftOut.length > 0 && (
              <>
                <p className="font-medium">{t("leftOut", { count: result.leftOut.length })}</p>
                <IssuedInvoiceHint problems={result.leftOut.flatMap(({ problems }) => problems)} />
                {result.leftOut.map(({ id, number, problems }) => (
                  <div key={id} className="space-y-1">
                    <Link href={`/invoices/${id}`} className="font-medium text-primary hover:underline">
                      <bdi>{number}</bdi>
                    </Link>
                    <UblProblems problems={problems} />
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
