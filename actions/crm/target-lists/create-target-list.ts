"use server";
import { z } from "zod";
import * as svc from "@/lib/crm/target-lists/service";
import { createTargetListSchema } from "./target-list-input";
import { runTargetListAction } from "./run";

export const createTargetList = async (data: z.input<typeof createTargetListSchema>) => {
  const parsed = createTargetListSchema.safeParse(data);
  if (!parsed.success) return { error: "Invalid input" };
  const { name, description, targetIds = [] } = parsed.data;
  if (!name) return { error: "name is required" };

  return runTargetListAction({ verb: "create" }, async (user) => ({
    data: await svc.createTargetList(user, { name, description }, targetIds),
  }));
};
