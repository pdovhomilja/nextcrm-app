"use server";
import * as svc from "@/lib/crm/opportunities/service";
import { runOpportunityAction } from "./run";

export const markOpportunityWon = async (opportunityId: string) => {
  if (!opportunityId) return { error: "id is required" };

  return runOpportunityAction({ verb: "update" }, async (user) => {
    await svc.markOpportunityWon(user, opportunityId);
    return { success: true };
  });
};
