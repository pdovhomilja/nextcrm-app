"use server";
import * as svc from "@/lib/crm/targets/service";
import { runTargetAction } from "./run";
import { targetFieldsSchema } from "./target-input";

export const createTarget = async (data: {
  last_name?: string;
  first_name?: string;
  email?: string;
  mobile_phone?: string;
  office_phone?: string;
  company?: string;
  company_website?: string;
  personal_website?: string;
  position?: string;
  social_x?: string;
  social_linkedin?: string;
  social_instagram?: string;
  social_facebook?: string;
  status?: boolean;
}) => {
  const parsed = targetFieldsSchema.safeParse(data);
  if (!parsed.success) return { error: "Invalid input" };
  if (!parsed.data.last_name && !parsed.data.company) return { error: "last_name or company is required" };

  return runTargetAction({ verb: "create" }, async (user) => ({ data: await svc.createTarget(user, parsed.data) }));
};
