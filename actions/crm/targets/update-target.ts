"use server";
import * as svc from "@/lib/crm/targets/service";
import { targetFieldsSchema } from "./target-input";
import { runTargetAction } from "./run";

export const updateTarget = async (data: {
  id: string;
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
  personal_email?: string;
  company_email?: string;
  company_phone?: string;
  city?: string;
  country?: string;
  industry?: string;
  employees?: string;
  description?: string;
  status?: boolean;
}) => {
  const { id, ...fields } = data ?? {};
  if (!id) return { error: "id is required" };
  const parsed = targetFieldsSchema.partial().safeParse(fields);
  if (!parsed.success) return { error: "Invalid input" };

  return runTargetAction({ verb: "update" }, async (user) => ({ data: await svc.updateTarget(user, id, parsed.data) }));
};
