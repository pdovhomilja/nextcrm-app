"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { decideApproval } from "@/actions/crm/opportunities/approval";
import type { PendingApproval } from "@/actions/crm/opportunities/get-pending-approvals";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";

const ApprovalsTable = ({ rows }: { rows: PendingApproval[] }) => {
  const router = useRouter();
  const t = useTranslations("CrmPage.approvals");
  const tTable = useTranslations("DataTable");
  const [rejecting, setRejecting] = useState<PendingApproval | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const decide = async (
    id: string,
    decision: "APPROVED" | "REJECTED",
    n?: string,
  ) => {
    setBusy(true);
    try {
      const res = await decideApproval(id, decision, n);
      if (res.error) toast.error(listErrorText(tTable, res.error));
      else {
        toast.success(decision === "APPROVED" ? t("approved") : t("rejected"));
        setRejecting(null);
        setNote("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {t("empty")}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-start text-muted-foreground">
              <th className="px-4 py-3">{t("deal")}</th>
              <th className="px-4 py-3">{tTable("columns.account")}</th>
              <th className="px-4 py-3">{t("rep")}</th>
              <th className="px-4 py-3">{tTable("columns.budget")}</th>
              <th className="px-4 py-3">{t("requested")}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="px-4 py-3">
                  <Link
                    className="font-medium hover:underline"
                    href={`/crm/opportunities/${r.id}`}
                  >
                    {r.name ?? r.id}
                  </Link>
                </td>
                <td className="px-4 py-3">{r.accountName ?? "—"}</td>
                <td className="px-4 py-3">{r.repName ?? "—"}</td>
                <td className="px-4 py-3">{r.budget.toLocaleString()}</td>
                <td className="px-4 py-3">
                  {r.approval_requested_at
                    ? <bdi>{new Date(r.approval_requested_at).toLocaleDateString()}</bdi>
                    : "—"}
                </td>
                <td className="px-4 py-3 text-end">
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => decide(r.id, "APPROVED")}
                    >
                      {t("approve")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setRejecting(r)}
                    >
                      {t("reject")}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>

      <Dialog
        open={!!rejecting}
        onOpenChange={(v) => {
          if (!v) setRejecting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("rejectTitle", { name: rejecting?.name ?? "" })}</DialogTitle>
          </DialogHeader>
          <Textarea
            placeholder={t("rejectPlaceholder")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
          />
          <DialogFooter>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => rejecting && decide(rejecting.id, "REJECTED", note)}
            >
              {t("rejectQuote")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

export default ApprovalsTable;
