"use server";
import { z } from "zod";
import * as svc from "@/lib/crm/target-lists/service";
import { updateTargetListSchema } from "./target-list-input";
import { runTargetListAction } from "./run";

export const updateTargetList = async (data: z.input<typeof updateTargetListSchema>) => {
  if (!data?.id) return { error: "id is required" };
  const parsed = updateTargetListSchema.safeParse(data);
  if (!parsed.success) return { error: "Invalid input" };
  const { id, ...fields } = parsed.data;

  return runTargetListAction({ verb: "update" }, async (user) => ({
    data: await svc.updateTargetList(user, id, fields),
  }));
};
