"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Pause, Pencil, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deleteInvoiceSchedule, setInvoiceSchedulePaused } from "@/actions/invoices/invoice-schedules";

interface ScheduleActionsProps {
  scheduleId: string;
  paused: boolean;
  ended: boolean;
}

export function ScheduleActions({ scheduleId, paused, ended }: ScheduleActionsProps) {
  const router = useRouter();
  const t = useTranslations("InvoicesPage");
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>, done: () => void) => {
    setBusy(true);
    try {
      await action();
      done();
    } catch {
      toast.error(t("recurring.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" asChild>
        <Link href={`/invoices/recurring/${scheduleId}/edit`}>
          <Pencil className="me-2 h-4 w-4" />
          {t("actions.edit")}
        </Link>
      </Button>
      {!ended && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => run(() => setInvoiceSchedulePaused(scheduleId, !paused), () => router.refresh())}
        >
          {paused ? <Play className="me-2 h-4 w-4" /> : <Pause className="me-2 h-4 w-4" />}
          {t(paused ? "recurring.resume" : "recurring.pause")}
        </Button>
      )}
      <Button
        variant="destructive"
        size="sm"
        disabled={busy}
        onClick={() => {
          if (!confirm(t("recurring.deleteConfirm"))) return;
          run(() => deleteInvoiceSchedule(scheduleId), () => {
            toast.success(t("recurring.deleted"));
            router.push("/invoices/recurring");
          });
        }}
      >
        <Trash2 className="me-2 h-4 w-4" />
        {t("actions.delete")}
      </Button>
    </div>
  );
}
