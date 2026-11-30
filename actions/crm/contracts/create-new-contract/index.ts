"use server";
import * as svc from "@/lib/crm/contracts/service";
import { CreateNewContract } from "./schema";
import { InputType, ReturnType } from "./types";

import { createSafeAction } from "@/lib/create-safe-action";
import { runContractAction } from "../run";

const handler = async (data: InputType): Promise<ReturnType> => {
  const { title, value, account, assigned_to, currency, ...rest } = data;

  if (!title || !value) {
    return {
      error: "Please fill in all the required fields.",
    };
  }

  return runContractAction({ verb: "create" }, async (user) => {
    await svc.createContract(user, {
      ...rest,
      title,
      value: parseFloat(value),
      account: account || undefined,
      assigned_to: assigned_to || undefined,
      currency: currency || undefined,
    });
    return { data: { title } };
  });
};

export const createNewContract = createSafeAction(CreateNewContract, handler);
