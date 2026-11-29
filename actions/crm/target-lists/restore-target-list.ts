"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const restoreTargetList = async (targetListId: string) => {
  if (!targetListId) return { error: "targetListId is required" };

  return runTargetListAction(
    { failure: "Failed to restore target list", alsoRevalidate: "/[locale]/(routes)/admin/audit-log" },
    async (user) => {
      await svc.restoreTargetList(user, targetListId);
      return { success: true };
    },
  );
};
