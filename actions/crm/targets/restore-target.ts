"use server";
import * as svc from "@/lib/crm/targets/service";
import { runTargetAction } from "./run";

export const restoreTarget = async (targetId: string) => {
  if (!targetId) return { error: "targetId is required" };

  return runTargetAction({ verb: "restore", alsoRevalidate: "/[locale]/(routes)/admin/audit-log" }, async (user) => {
    await svc.restoreTarget(user, targetId);
    return { success: true };
  });
};
