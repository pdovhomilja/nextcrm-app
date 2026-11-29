"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const addTargetsToList = async (targetListId: string, targetIds: string[]) => {
  if (!Array.isArray(targetIds) || targetIds.length === 0) {
    return { error: "targetIds must be a non-empty array" };
  }

  // Targets the caller cannot access are dropped by the service.
  return runTargetListAction({ failure: "Failed to add targets to list" }, async (user) => {
    const { count } = await svc.addTargetsToList(user, targetListId, targetIds);
    return { added: count };
  });
};
