"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { deletePayment } from "@/actions/invoices/delete-payment";
import { isolate } from "@/i18n/isolate";

/** `amount` and `date` as the list shows them. */
export function DeletePaymentButton({ paymentId, amount, date }: { paymentId: string; amount: string; date: string }) {
  const router = useRouter();
  const t = useTranslations("InvoicesPage");
  const td = useTranslations("InvoiceDetail");
  const tc = useTranslations("Common");
  const [pending, start] = useTransition();

  const confirm = () => start(async () => {
    try {
      const result = await deletePayment(paymentId);
      if ("error" in result) {
        toast.error(t(result.error === "FORBIDDEN" ? "payment.deleteForbidden" : "payment.gone"));
      } else {
        toast.success(td("activityPaymentDeleted"));
      }
      router.refresh();
    } catch {
      toast.error(td("actionFailed"));
    }
  });

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" disabled={pending} aria-label={t("payment.delete")} title={t("payment.delete")}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("payment.delete")}</AlertDialogTitle>
          <AlertDialogDescription>
            {isolate(t("payment.deleteConfirm", { amount, date }), amount, date)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={confirm}>{t("actions.delete")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
