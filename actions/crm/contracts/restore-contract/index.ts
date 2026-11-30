"use server";
import * as svc from "@/lib/crm/contracts/service";
import { runContractAction } from "../run";

export const restoreContract = async (contractId: string) => {
  if (!contractId) return { error: "contractId is required" };

  return runContractAction(
    { verb: "restore", revalidate: ["/[locale]/(routes)/crm/contracts", "/[locale]/(routes)/admin/audit-log"] },
    async (user) => {
      await svc.restoreContract(user, contractId);
      return { success: true };
    },
  );
};
