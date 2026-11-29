"use server";
import * as svc from "@/lib/crm/target-lists/service";
import { runTargetListAction } from "./run";

export const createTargetList = async (data: {
  name: string;
  description?: string;
  targetIds?: string[];
}) => {
  const { name, description, targetIds = [] } = data;
  if (!name) return { error: "name is required" };

  return runTargetListAction({ failure: "Failed to create target list" }, async (user) => ({
    data: await svc.createTargetList(user, { name, description }, targetIds),
  }));
};
