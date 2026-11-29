"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const deleteTargetList = async (targetListId: string) => {
  if (!targetListId) return { error: "targetListId is required" };

  return runTargetListAction({ failure: "Failed to delete target list" }, async (user) => {
    await svc.deleteTargetList(user, targetListId);
    return { success: true };
  });
};
