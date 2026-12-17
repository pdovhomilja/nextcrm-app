"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FileCheck2, Loader2 } from "lucide-react";
import { requestApproval } from "@/actions/crm/opportunities/approval";
import { listErrorText } from "@/lib/list-action-error";

const RequestApprovalButton = ({ opportunityId }: { opportunityId: string }) => {
  const t = useTranslations("CrmOpportunityDetail");
  const tTable = useTranslations("DataTable");
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setLoading(true);
    try {
      const res = await requestApproval(opportunityId);
      if (res.error) toast.error(listErrorText(tTable, res.error));
      else {
        toast.success(t("approvalRequested"));
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button variant="outline" size="sm" onClick={submit} disabled={loading}>
      {loading ? (
        <Loader2 className="h-4 w-4 me-2 animate-spin" />
      ) : (
        <FileCheck2 className="h-4 w-4 me-2" />
      )}
      {t("requestApproval")}
    </Button>
  );
};

export default RequestApprovalButton;
