"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { setAccountPartner } from "@/actions/crm/accounts/set-account-partner";
import { listErrorText } from "@/lib/list-action-error";

type Props = {
  accountId: string;
  partnerUserId: string | null;
  partners: { id: string; name: string | null; email: string }[];
};

const NONE = "none";

/** Rendered for admins and managers only (the page decides); the action re-checks the role. */
const AccountPartnerCard = ({ accountId, partnerUserId, partners }: Props) => {
  const t = useTranslations("CrmAccountDetail");
  const tTable = useTranslations("DataTable");
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const onChange = async (value: string) => {
    setBusy(true);
    try {
      const res = await setAccountPartner(accountId, value === NONE ? null : value);
      if (res.error) toast.error(listErrorText(tTable, res.error));
      else router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle>{t("partner")}</CardTitle>
        <Select value={partnerUserId ?? NONE} onValueChange={onChange} disabled={busy}>
          <SelectTrigger className="w-64" aria-label={t("partner")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t("noPartner")}</SelectItem>
            {partners.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name ?? p.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {t("partnerHelp")}
      </CardContent>
    </Card>
  );
};

export default AccountPartnerCard;
