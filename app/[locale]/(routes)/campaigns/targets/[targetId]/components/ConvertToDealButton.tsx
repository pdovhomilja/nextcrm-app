"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";
import { Button } from "@/components/ui/button";
import { Handshake, Loader2 } from "lucide-react";
import { convertTargetToDeal } from "@/actions/crm/targets/convert-target-to-deal";

const ConvertToDealButton = ({ targetId }: { targetId: string }) => {
  const router = useRouter();
  const t = useTranslations("CampaignsPage.targetDetail");
  const tError = useTranslations("DataTable");
  const [isLoading, setIsLoading] = useState(false);

  const handleConvert = async () => {
    setIsLoading(true);
    try {
      const res = await convertTargetToDeal(targetId);
      if ("error" in res) {
        toast.error(listErrorText(tError, res.error));
      } else {
        toast.success(t("converted"));
        router.push(`/crm/opportunities/${res.opportunityId}`);
      }
    } catch (error) {
      toast.error(tError("errors.convertTarget"));
    } finally {
      setIsLoading(false);
    }
  };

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
