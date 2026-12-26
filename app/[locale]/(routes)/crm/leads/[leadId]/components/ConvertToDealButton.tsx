"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { Button } from "@/components/ui/button";
import { Handshake, Loader2 } from "lucide-react";
import { convertLeadToDeal } from "@/actions/crm/leads/convert-lead-to-deal";

/** `opportunityId`: the deal this lead was converted to, unless that deal was deleted. Shown only if the user may open it. */
const ConvertToDealButton = ({ leadId, opportunityId, canOpenDeal }: { leadId: string; opportunityId?: string; canOpenDeal?: boolean }) => {
  const router = useRouter();
  const t = useTranslations("CrmLeadDetail");
  const tError = useTranslations("DataTable");
  const [isLoading, setIsLoading] = useState(false);

  const handleConvert = async () => {
    setIsLoading(true);
    try {
      const res = await convertLeadToDeal(leadId);
      if (res.error !== undefined) {
        toast.error(listErrorText(tError, res.error));
      } else {
        toast.success(t("converted"));
        router.push(`/crm/opportunities/${res.opportunityId}`);
      }
    } catch (error) {
      toast.error(tError("errors.convertLead"));
    } finally {
      setIsLoading(false);
    }
  };

  if (opportunityId && !canOpenDeal) return null;

  if (opportunityId) {
    return (
      <Button variant="outline" size="sm" asChild>
        <Link href={`/crm/opportunities/${opportunityId}`}>
          <Handshake className="h-4 w-4 me-2" />
          {t("openDeal")}
        </Link>
      </Button>
    );
  }

  return (
    <Button variant="outline" size="sm" onClick={handleConvert} disabled={isLoading}>
      {isLoading ? (
        <Loader2 className="h-4 w-4 me-2 animate-spin" />
      ) : (
        <Handshake className="h-4 w-4 me-2" />
      )}
      {t("convertToDeal")}
    </Button>
  );
};

export default ConvertToDealButton;
