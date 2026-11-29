"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const updateTargetList = async (data: {
  id: string;
  name?: string;
  description?: string;
  status?: boolean;
}) => {
  const { id, name, description, status } = data;
  if (!id) return { error: "id is required" };

  return runTargetListAction({ failure: "Failed to update target list" }, async (user) => ({
    data: await svc.updateTargetList(user, id, { name, description, status }),
  }));
};
