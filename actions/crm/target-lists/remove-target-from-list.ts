"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const removeTargetFromList = async (targetListId: string, targetId: string) => {
  if (!targetId) return { error: "targetId is required" };

  const res = await runTargetListAction({ verb: "remove" }, (user) =>
    svc.removeTargetsFromList(user, targetListId, [targetId]),
  );
  if (res.error !== undefined) return { error: res.error };
  // A target that is not in the list was an error before the service, so it stays one.
  if (res.count === 0) return { error: "Failed to remove target from list" };
  return { success: true };
};
