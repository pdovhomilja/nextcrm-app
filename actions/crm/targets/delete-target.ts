"use server";
import * as svc from "@/lib/crm/targets/service";
import { runTargetAction } from "./run";

export const deleteTarget = async (targetId: string) => {
  if (!targetId) return { error: "targetId is required" };

  return runTargetAction({ verb: "delete" }, async (user) => {
    await svc.deleteTarget(user, targetId);
    return { success: true };
  });
};
