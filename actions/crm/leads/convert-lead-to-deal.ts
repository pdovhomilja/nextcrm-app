"use server";
import * as svc from "@/lib/crm/leads/service";
import { runLeadAction } from "./run";

export const convertLeadToDeal = async (leadId: string) => {
  if (!leadId) return { error: "leadId is required" };

  return runLeadAction(
    { verb: "convert", auth: { partner: true }, alsoRevalidate: "/[locale]/(routes)/crm/opportunities" },
    (user) => svc.convertLead(user, leadId),
  );
};
