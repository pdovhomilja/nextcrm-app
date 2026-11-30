"use server";
import * as svc from "@/lib/crm/contracts/service";
import { UpdateContract } from "./schema";
import { InputType, ReturnType } from "./types";

import { createSafeAction } from "@/lib/create-safe-action";
import { runContractAction } from "../run";

const handler = async (data: InputType): Promise<ReturnType> => {
  const { id, v, title, value, account, assigned_to, currency, ...rest } = data;

  if (!id) {
    return {
      error: "No contract ID provided.",
    };
  }

  if (!title || !value) {
    return {
      error: "Please fill in all the required fields.",
    };
  }

  return runContractAction({ verb: "update" }, async (user) => {
    await svc.updateContract(user, id, {
      ...rest,
      v: v + 1,
      title,
      value: parseFloat(value),
      account: account || undefined,
      assigned_to: assigned_to || undefined,
      currency: currency || undefined,
    });
    return { data: { title } };
  });
};

export const updateContract = createSafeAction(UpdateContract, handler);
