"use server";
import * as svc from "@/lib/crm/products/service";
import { runProductAction } from "../run";

export const deleteProduct = async (id: string) => {
  if (typeof id !== "string" || !id) return { error: "Failed to delete product" };

  return runProductAction({ verb: "delete" }, async (user) => {
    await svc.deleteProduct(user, id);
    return { data: { id } };
  });
};
