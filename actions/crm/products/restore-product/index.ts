"use server";
import * as svc from "@/lib/crm/products/service";
import { runProductAction } from "../run";

export const restoreProduct = async (productId: string) => {
  if (typeof productId !== "string" || !productId) return { error: "productId is required" };

  return runProductAction(
    { verb: "restore", alsoRevalidate: "/[locale]/(routes)/admin/audit-log" },
    async (user) => {
      await svc.restoreProduct(user, productId);
      return { success: true };
    },
  );
};
