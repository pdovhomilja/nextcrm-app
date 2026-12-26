"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { EInvoiceFormat } from "@/lib/invoices/einvoice-files";
import type { EInvoiceProblem } from "@/lib/invoices/ubl";
import { downloadBlob } from "@/lib/spreadsheet/export-targets";
import { EInvoiceProblems, IssuedInvoiceHint } from "../../components/e-invoice-problems";

export function DownloadEInvoiceButton({ invoiceId, format }: { invoiceId: string; format: EInvoiceFormat }) {
  const t = useTranslations("InvoicesPage");
  const td = useTranslations("InvoiceDetail");
  const te = useTranslations("EInvoice");
  const [loading, setLoading] = useState(false);
  const [problems, setProblems] = useState<EInvoiceProblem[] | null>(null);

  const handleDownload = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/invoices/${invoiceId}/${format}`);
      if (response.status === 422) {
        setProblems((await response.json()).problems);
        return;
      }
      if (!response.ok) throw new Error(String(response.status));
      const name = response.headers.get("Content-Disposition")!.split("''")[1];
      downloadBlob(await response.blob(), decodeURIComponent(name));
    } catch {
      toast.error(td("actionFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={handleDownload} disabled={loading}>
        <FileCode className="me-2 h-4 w-4" />
        {t(format === "ubl" ? "actions.downloadUbl" : "actions.downloadIsdoc")}
      </Button>
      <Dialog open={problems !== null} onOpenChange={() => setProblems(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{te("notExported")}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-4 overflow-y-auto">
            <EInvoiceProblems problems={problems ?? []} />
            <IssuedInvoiceHint problems={problems ?? []} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
