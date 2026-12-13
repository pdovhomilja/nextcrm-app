"use client";

import Link from "next/link";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

import { getColumns } from "../products/table-components/columns";
import { ProductsDataTable } from "../products/table-components/data-table";
import CreateProductForm from "../products/_forms/create-product";
import { ImportProductsDialog } from "../products/components/ImportProductsDialog";

import type { crm_ProductCategories } from "@prisma/client";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

interface ProductsViewProps {
  data: any[];
  categories: crm_ProductCategories[];
  currencies: { code: string; name: string; symbol: string }[];
}

const ProductsView = ({ data, categories, currencies }: ProductsViewProps) => {
  const t = useTranslations("ProductsPage");
  const tAll = useTranslations();
  const columns = useMemo(() => getColumns(tAll), [tAll]);
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex justify-between">
          <CardTitle>
            <Link href="/crm/products" className="hover:underline">
              {t("catalog")}
            </Link>
          </CardTitle>

          <div className="flex space-x-2">
            <ImportProductsDialog />
            <CreateProductForm
              categories={categories}
              currencies={currencies}
            />
          </div>
        </div>
        <Separator />
      </CardHeader>
      <CardContent>
        {!data || data.length === 0 ? (
          t("empty")
        ) : (
          <ProductsDataTable data={data} columns={columns} />
        )}
      </CardContent>
    </Card>
  );
};

export default ProductsView;
