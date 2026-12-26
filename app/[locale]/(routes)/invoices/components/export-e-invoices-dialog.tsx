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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { exportEInvoices } from "@/actions/invoices/export-e-invoices";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import type { EInvoiceFormat } from "@/lib/invoices/einvoice-files";
import { downloadBlob } from "@/lib/spreadsheet/export-targets";
import { EInvoiceProblems, IssuedInvoiceHint } from "./e-invoice-problems";

/** The first and the last day of the previous month, the one that is usually handed over. */
function lastMonth() {
  const [year, month] = formatInAppTimeZone(new Date(), "YYYY-MM").split("-").map(Number);
  const day = (date: number) => new Date(date).toISOString().slice(0, 10);
  return { from: day(Date.UTC(year, month - 2, 1)), to: day(Date.UTC(year, month - 1, 0)) };
}

export function ExportEInvoicesDialog() {
  const t = useTranslations("EInvoice.export");
  const [range, setRange] = useState(lastMonth);
  const [format, setFormat] = useState<EInvoiceFormat>("ubl");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ exported: number; leftOut: Awaited<ReturnType<typeof exportEInvoices>>["leftOut"] } | null>(null);

  const change = (dates: Partial<typeof range>) => {
    setRange({ ...range, ...dates });
    setResult(null);
  };

  const handleExport = async () => {
    setLoading(true);
    setResult(null);
    try {
      const { zip, ...rest } = await exportEInvoices({ ...range, format });
      if (zip) {
        const bytes = Uint8Array.from(atob(zip), (char) => char.charCodeAt(0));
        downloadBlob(new Blob([bytes], { type: "application/zip" }), `invoices-${format}-${range.from}-${range.to}.zip`);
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
        <div className="space-y-2">
          <Label htmlFor="e-invoice-format">{t("format")}</Label>
          <Select
            value={format}
            onValueChange={(value: EInvoiceFormat) => {
              setFormat(value);
              setResult(null);
            }}
          >
            <SelectTrigger id="e-invoice-format">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ubl">{t("ubl")}</SelectItem>
              <SelectItem value="isdoc">{t("isdoc")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="e-invoice-from">{t("from")}</Label>
            <Input id="e-invoice-from" type="date" value={range.from} onChange={(e) => change({ from: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="e-invoice-to">{t("to")}</Label>
            <Input id="e-invoice-to" type="date" value={range.to} onChange={(e) => change({ to: e.target.value })} />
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
                    <EInvoiceProblems problems={problems} />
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
