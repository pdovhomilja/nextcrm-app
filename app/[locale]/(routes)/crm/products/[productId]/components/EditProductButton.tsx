"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Pencil } from "lucide-react";
import UpdateProductForm from "@/app/[locale]/(routes)/crm/products/_forms/update-product";
import type { crm_ProductCategories } from "@prisma/client";

interface EditProductButtonProps {
  product: {
    id: string;
    name: string;
    description: string | null;
    sku: string | null;
    type: string;
    status: string;
    unit_price: number;
    unit_cost: number | null;
    currency: string;
    tax_rate: number | null;
    unit: string | null;
    unit_code: string | null;
    is_recurring: boolean;
    billing_period: string | null;
    category: { id: string; name: string } | null;
  };
  categories: crm_ProductCategories[];
  currencies: { code: string; name: string; symbol: string }[];
}

export function EditProductButton({
  product,
  categories,
  currencies,
}: EditProductButtonProps) {
  const t = useTranslations("CrmProductDetail");
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Pencil className="me-2 h-4 w-4" />
        {t("edit")}
      </Button>
      <UpdateProductForm
        onOpen={open}
        setOpen={setOpen}
        product={product}
        categories={categories}
        currencies={currencies}
      />
    </>
  );
}
