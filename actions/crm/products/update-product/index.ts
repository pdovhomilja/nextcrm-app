"use server";
import * as svc from "@/lib/crm/products/service";
import type { ProductInput } from "@/lib/crm/products/types";
import { UpdateProduct } from "../product-input";
import { InputType, ReturnType } from "./types";
import { createSafeAction } from "@/lib/create-safe-action";
import { runProductAction } from "../run";

const handler = async (data: InputType): Promise<ReturnType> => {
  const { id, description, sku, unit_price, unit_cost, tax_rate, unit, categoryId, ...rest } = data;
  // A key the form left out is not touched; "" clears an optional field.
  const input: ProductInput = {
    ...rest,
    ...(description !== undefined && { description: description || null }),
    ...(sku !== undefined && { sku: sku || null }),
    ...(unit_price !== undefined && { unit_price: parseFloat(unit_price) }),
    ...(unit_cost !== undefined && { unit_cost: unit_cost ? parseFloat(unit_cost) : null }),
    ...(tax_rate !== undefined && { tax_rate: tax_rate ? parseFloat(tax_rate) : null }),
    ...(unit !== undefined && { unit: unit || null }),
    ...(categoryId !== undefined && { categoryId: categoryId || null }),
  };
  return runProductAction(
    { verb: "update", alsoRevalidate: `/[locale]/(routes)/crm/products/${id}` },
    async (user) => {
      const product = await svc.updateProduct(user, id, input);
      return { data: { id: product.id, name: product.name } };
    },
  );
};

export const updateProduct = createSafeAction(UpdateProduct, handler);
