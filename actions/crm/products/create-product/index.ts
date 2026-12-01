"use server";
import * as svc from "@/lib/crm/products/service";
import { CreateProduct } from "../product-input";
import { InputType, ReturnType } from "./types";
import { createSafeAction } from "@/lib/create-safe-action";
import { runProductAction } from "../run";

const handler = async (data: InputType): Promise<ReturnType> => {
  const { description, sku, unit_price, unit_cost, tax_rate, unit, categoryId, ...rest } = data;
  return runProductAction({ verb: "create" }, async (user) => {
    // The form sends "" for an empty field and prices as strings.
    const product = await svc.createProduct(user, {
      ...rest,
      description: description || undefined,
      sku: sku || undefined,
      unit_price: parseFloat(unit_price),
      unit_cost: unit_cost ? parseFloat(unit_cost) : undefined,
      tax_rate: tax_rate ? parseFloat(tax_rate) : undefined,
      unit: unit || undefined,
      categoryId: categoryId || undefined,
    });
    return { data: { id: product.id, name: product.name } };
  });
};

export const createProduct = createSafeAction(CreateProduct, handler);
