"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SendEmailDialog } from "./send-email-dialog";
import { AddPaymentDialog } from "./add-payment-dialog";
import { DownloadEInvoiceButton } from "./download-e-invoice-button";
import {
  Pencil,
  Copy,
  FileDown,
  Ban,
  Bell,
  BellOff,
  CheckCircle,
  RefreshCw,
} from "lucide-react";
import { issueInvoice } from "@/actions/invoices/issue-invoice";
import { cancelInvoice } from "@/actions/invoices/cancel-invoice";
import { duplicateInvoice } from "@/actions/invoices/duplicate-invoice";
import { setRemindersPaused } from "@/actions/invoices/set-reminders-paused";
import { regenerateInvoicePdf } from "@/actions/invoices/regenerate-pdf";

interface InvoiceActionsProps {
  invoiceId: string;
  status: string;
  balanceDue: string;
  currency: string;
  accountEmail?: string;
  /** Undefined: payment reminders do not concern this invoice */
  remindersPaused?: boolean;
}

export function InvoiceActions({
  invoiceId,
  status,
  balanceDue,
  currency,
  accountEmail,
  remindersPaused,
}: InvoiceActionsProps) {
  const router = useRouter();
  const t = useTranslations("InvoicesPage");
  const td = useTranslations("InvoiceDetail");
  const [loading, setLoading] = useState<string | null>(null);

  const isDraft = status === "DRAFT";
  const canPay = [
    "ISSUED",
    "SENT",
    "PARTIALLY_PAID",
    "OVERDUE",
  ].includes(status);
  const canSend = ["ISSUED", "SENT", "OVERDUE"].includes(status);

  const handleAction = async (action: "issue" | "cancel" | "duplicate") => {
    setLoading(action);
    try {
      if (action === "issue") {
        const result = await issueInvoice({ invoiceId });
        if ("error" in result) {
          if (result.error === "NOT_DRAFT") {
            toast.error(t("notDraft"));
            router.refresh();
          } else if (result.error === "CHANGED_MEANWHILE") {
            toast.error(t("changedMeanwhile"));
            router.refresh();
          } else if (result.error === "TAX_RATE_DELETED") {
            toast.error(t("taxRateDeleted"));
          } else if (result.error === "NO_SERIES") {
            toast.error(t("noSeries"), { duration: 15000 });
          } else if (result.error === "FX_RATE_UNAVAILABLE") {
            toast.error(t("fxRateUnavailable", { from: result.from, to: result.to }));
          } else {
            const message = result.error === "LINE_RATE" ? "vatRateMismatch" : "vatReasonMissing";
            toast.error(t(message, { line: result.line, item: result.item }), { duration: 15000 });
          }
          return;
        }
        toast.success(td("issued"));
        router.refresh();
      } else if (action === "cancel") {
        const result = await cancelInvoice(invoiceId);
        if ("error" in result) {
          toast.error(t("notDraft"));
          router.refresh();
          return;
        }
        toast.success(td("cancelled"));
        router.refresh();
      } else {
        const result = await duplicateInvoice(invoiceId);
        toast.success(td("duplicated"));
        router.push(`/invoices/${result.id}`);
      }
    } catch {
      toast.error(td("actionFailed"));
    } finally {
      setLoading(null);
    }
  };

  const handleRegenerate = async () => {
    setLoading("regenerate");
    const res = await regenerateInvoicePdf(invoiceId);
    if (res.ok) {
      toast.success(t("pdfRegenerated.title"));
      router.refresh();
    } else {
      toast.error(td("actionFailed"));
    }
    setLoading(null);
  };

  const handleReminders = async () => {
    setLoading("reminders");
    try {
      await setRemindersPaused(invoiceId, !remindersPaused);
      router.refresh();
    } catch {
      toast.error(t("reminders.failed"));
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {isDraft && (
        <>
          <Link href={`/invoices/${invoiceId}/edit`}>
            <Button variant="outline" size="sm">
              <Pencil className="me-2 h-4 w-4" />
              {t("actions.edit")}
            </Button>
          </Link>
          <Button
            variant="default"
            size="sm"
            onClick={() => handleAction("issue")}
            disabled={loading === "issue"}
          >
            <CheckCircle className="me-2 h-4 w-4" />
            {loading === "issue" ? td("issuing") : t("actions.issue")}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              if (confirm(td("confirmCancel"))) {
                handleAction("cancel");
              }
            }}
            disabled={loading === "cancel"}
          >
            <Ban className="me-2 h-4 w-4" />
            {t("actions.cancel")}
          </Button>
        </>
      )}

      {canSend && (
        <SendEmailDialog
          invoiceId={invoiceId}
          defaultEmail={accountEmail}
        />
      )}

      {canPay && (
        <AddPaymentDialog
          key={balanceDue} // it suggests the balance as the amount
          invoiceId={invoiceId}
          balanceDue={balanceDue}
          currency={currency}
        />
      )}

      {canPay && remindersPaused !== undefined && (
        <Button
          variant="outline"
          size="sm"
          onClick={handleReminders}
          disabled={loading === "reminders"}
        >
          {remindersPaused ? (
            <Bell className="me-2 h-4 w-4" />
          ) : (
            <BellOff className="me-2 h-4 w-4" />
          )}
          {t(remindersPaused ? "reminders.resume" : "reminders.pause")}
        </Button>
      )}

      <Button
        variant="outline"
        size="sm"
        onClick={() => handleAction("duplicate")}
        disabled={loading === "duplicate"}
      >
        <Copy className="me-2 h-4 w-4" />
        {t("actions.duplicate")}
      </Button>

      <a
        href={`/api/invoices/${invoiceId}/pdf`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Button variant="outline" size="sm">
          <FileDown className="me-2 h-4 w-4" />
          {t("actions.downloadPdf")}
        </Button>
      </a>

      {!isDraft && status !== "CANCELLED" && (
        <>
          <DownloadEInvoiceButton invoiceId={invoiceId} format="ubl" />
          <DownloadEInvoiceButton invoiceId={invoiceId} format="isdoc" />
        </>
      )}

      {!isDraft && (
        <Button
          variant="outline"
          size="sm"
          onClick={handleRegenerate}
          disabled={loading === "regenerate"}
          title={td("regenerateHint")}
        >
          <RefreshCw className="me-2 h-4 w-4" />
          {loading === "regenerate" ? td("regenerating") : td("regenerate")}
        </Button>
      )}
    </div>
  );
}
