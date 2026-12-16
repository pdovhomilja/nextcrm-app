"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  setCaseStudyCandidate,
  setCaseStudyApproved,
} from "@/actions/crm/accounts/case-study";
import { listErrorText } from "@/lib/list-action-error";

type Props = {
  accountId: string;
  candidate: boolean;
  approved: boolean;
  canApprove: boolean; // manager/admin — computed server-side by the page
};

const CaseStudyCard = ({ accountId, candidate, approved, canApprove }: Props) => {
  const t = useTranslations("CrmAccountDetail");
  const tTable = useTranslations("DataTable");
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<{ error?: string }>) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res.error) toast.error(listErrorText(tTable, res.error));
      else router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2">
          {t("caseStudy")}
          {approved ? (
            <Badge>{t("approved")}</Badge>
          ) : candidate ? (
            <Badge variant="secondary">{t("candidate")}</Badge>
          ) : null}
        </CardTitle>
        <div className="flex gap-2">
          {candidate ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => setCaseStudyCandidate(accountId, false))}
            >
              {t("withdrawCandidacy")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => setCaseStudyCandidate(accountId, true))}
            >
              {t("flagCandidate")}
            </Button>
          )}
          {canApprove && candidate && !approved && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => run(() => setCaseStudyApproved(accountId, true))}
            >
              {t("approveCaseStudy")}
            </Button>
          )}
          {canApprove && approved && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => setCaseStudyApproved(accountId, false))}
            >
              {t("revokeApproval")}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {t("caseStudyHelp")}
      </CardContent>
    </Card>
  );
};

export default CaseStudyCard;
