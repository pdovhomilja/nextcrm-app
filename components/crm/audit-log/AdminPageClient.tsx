"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { listErrorText } from "@/lib/list-action-error";
import { AuditAdminTable } from "./AdminTable";
import { restoreAccount } from "@/actions/crm/accounts/restore-account";
import { restoreContact } from "@/actions/crm/contacts/restore-contact";
import { restoreLead } from "@/actions/crm/leads/restore-lead";
import { restoreOpportunity } from "@/actions/crm/opportunities/restore-opportunity";
import { restoreContract } from "@/actions/crm/contracts/restore-contract";
import { restoreTarget } from "@/actions/crm/targets/restore-target";
import { restoreTargetList } from "@/actions/crm/target-lists/restore-target-list";
import { restoreProduct } from "@/actions/crm/products/restore-product";

// Pass the same props as AuditAdminTable (minus onRestore which we provide internally)
type Props = Omit<React.ComponentProps<typeof AuditAdminTable>, "onRestore">;

export function AdminAuditLogClient(props: Props) {
  const router = useRouter();
  const t = useTranslations("AuditLog");
  const tTable = useTranslations("DataTable");
  const [, startTransition] = useTransition();

  const handleRestore = (entityType: string, entityId: string) => {
    startTransition(async () => {
      let result: { error?: string; success?: boolean };
      switch (entityType) {
        case "account":
          result = await restoreAccount(entityId);
          break;
        case "contact":
          result = await restoreContact(entityId);
          break;
        case "lead":
          result = await restoreLead(entityId);
          break;
        case "opportunity":
          result = await restoreOpportunity(entityId);
          break;
        case "contract":
          result = await restoreContract(entityId);
          break;
        case "target":
          result = await restoreTarget(entityId);
          break;
        case "target_list":
          result = await restoreTargetList(entityId);
          break;
        case "product":
          result = await restoreProduct(entityId);
          break;
        default:
          result = { error: t("unknownEntityType") };
      }
      if (result.error) {
        toast.error(listErrorText(tTable, result.error));
      } else {
        toast.success(t("restoreSuccess"));
        router.refresh();
      }
    });
  };

  return <AuditAdminTable {...props} onRestore={handleRestore} />;
}
