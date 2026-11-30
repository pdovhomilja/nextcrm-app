"use server";
import * as svc from "@/lib/crm/contracts/service";
import { DeleteContract } from "./schema";
import { InputType, ReturnType } from "./types";

import { createSafeAction } from "@/lib/create-safe-action";
import { runContractAction } from "../run";

const handler = async (data: InputType): Promise<ReturnType> => {
  const { id } = data;

  if (!id) {
    return {
      error: "Please fill in all the required fields.",
    };
  }

  return runContractAction({ verb: "delete" }, async (user) => {
    await svc.deleteContract(user, id);
    return { data: { id } };
  });
};

export const deleteContract = createSafeAction(DeleteContract, handler);
