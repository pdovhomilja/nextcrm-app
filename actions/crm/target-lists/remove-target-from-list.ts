"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const removeTargetFromList = async (targetListId: string, targetId: string) => {
  if (!targetId) return { error: "targetId is required" };

  return runTargetListAction({ failure: "Failed to remove target from list" }, async (user) => {
    const { count } = await svc.removeTargetsFromList(user, targetListId, [targetId]);
    // A target that is not in the list was an error before the service, so it stays one.
    if (count === 0) throw new Error("not a member");
    return { success: true };
  });
};
