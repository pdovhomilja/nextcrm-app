"use client";

import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { crm_ProductCategories } from "@prisma/client";

import { useAction } from "@/hooks/use-action";
import { updateProduct } from "@/actions/crm/products/update-product";

import { FormInput } from "@/components/form/form-input";
import FormSheetNoTrigger from "@/components/sheets/form-sheet-no-trigger";
import { FormSubmit } from "@/components/form/form-submit";
import { FormTextarea } from "@/components/form/form-textarea";
import { FormSelect } from "@/components/form/from-select";
import { NO_UNIT_CODE, UNIT_CODES, type UnitCode } from "@/lib/invoices/einvoice";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

interface UpdateProductFormProps {
  onOpen: boolean;
  setOpen: (open: boolean) => void;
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
  currencies?: { code: string; name: string; symbol: string }[];
}

// The select cannot hold an empty value, so "no category" has its own id; it is sent as null.
const NO_CATEGORY = "none";

const UpdateProductForm = ({
  onOpen,
  setOpen,
  product,
  categories,
  currencies = [],
}: UpdateProductFormProps) => {
  const router = useRouter();
  const t = useTranslations("ProductsPage");
  const f = useTranslations("ProductsPage.form");
  const c = useTranslations("Common");
  const tEInvoice = useTranslations("EInvoice");
  const [isRecurring, setIsRecurring] = useState(product.is_recurring);

  const { execute, fieldErrors, isLoading } = useAction(updateProduct, {
    onSuccess: () => {
      toast.success(f("updateSuccess"));
      setOpen(false);
      router.refresh();
    },
    onError: (error) => {
      toast.error(error);
    },
  });

  const onAction = async (formData: FormData) => {
    const name = formData.get("name") as string;
    // Optional fields go as typed: "" clears the stored value.
    const sku = formData.get("sku") as string;
    const type = formData.get("type") as "PRODUCT" | "SERVICE" | undefined;
    const status = formData.get("status") as
      | "DRAFT"
      | "ACTIVE"
      | "ARCHIVED"
      | undefined;
    const unit_price = (formData.get("unit_price") as string) || undefined;
    const unit_cost = formData.get("unit_cost") as string;
    const currency = (formData.get("currency") as string) || undefined;
    const tax_rate = formData.get("tax_rate") as string;
    const unit = formData.get("unit") as string;
    const unitCode = formData.get("unit_code") as UnitCode | typeof NO_UNIT_CODE;
    const unit_code = unitCode !== NO_UNIT_CODE ? unitCode : null;
    const category = formData.get("categoryId") as string;
    const categoryId = category && category !== NO_CATEGORY ? category : null;
    const description = formData.get("description") as string;
    const billing_period = isRecurring
      ? ((formData.get("billing_period") as string) as
          | "MONTHLY"
          | "QUARTERLY"
          | "ANNUALLY"
          | "ONE_TIME"
          | undefined)
      : null;

    await execute({
      id: product.id,
      name,
      sku,
      type,
      status,
      unit_price,
      unit_cost,
      currency,
      tax_rate,
      unit,
      unit_code,
      is_recurring: isRecurring,
      billing_period,
      categoryId,
      description,
    });
  };

  if (!onOpen) return null;

  return (
    <FormSheetNoTrigger
      title={f("updateTitle")}
      description={f("updateDescription")}
      open={onOpen}
      setOpen={setOpen}
    >
      <form action={onAction} className="space-y-4">
        <FormInput
          id="name"
          label={f("name")}
          type="text"
          errors={fieldErrors}
          defaultValue={product.name}
        />
        <FormInput
          id="sku"
          label={f("sku")}
          type="text"
          errors={fieldErrors}
          defaultValue={product.sku ?? ""}
        />
        <FormSelect
          id="type"
          label={f("type")}
          type="hidden"
          data={[
            { id: "PRODUCT", name: t("type.PRODUCT") },
            { id: "SERVICE", name: t("type.SERVICE") },
          ]}
          errors={fieldErrors}
          defaultValue={product.type}
        />
        <FormSelect
          id="status"
          label={f("status")}
          type="hidden"
          data={[
            { id: "DRAFT", name: t("status.DRAFT") },
            { id: "ACTIVE", name: t("status.ACTIVE") },
            { id: "ARCHIVED", name: t("status.ARCHIVED") },
          ]}
          errors={fieldErrors}
          defaultValue={product.status}
        />
        <div className="grid grid-cols-2 gap-4">
          <FormInput
            id="unit_price"
            label={f("unitPrice")}
            type="text"
            errors={fieldErrors}
            defaultValue={String(product.unit_price)}
          />
          <FormInput
            id="unit_cost"
            label={f("unitCost")}
            type="text"
            errors={fieldErrors}
            defaultValue={product.unit_cost != null ? String(product.unit_cost) : ""}
          />
        </div>
        <FormSelect
          id="currency"
          label={f("currency")}
          type="hidden"
          data={currencies.map((c) => ({
            id: c.code,
            name: `${c.symbol} ${c.code} — ${c.name}`,
          }))}
          errors={fieldErrors}
          defaultValue={product.currency}
        />
        <div className="grid grid-cols-2 gap-4">
          <FormInput
            id="tax_rate"
            label={f("taxRate")}
            type="text"
            errors={fieldErrors}
            defaultValue={product.tax_rate != null ? String(product.tax_rate) : ""}
          />
          <FormInput
            id="unit"
            label={f("unit")}
            type="text"
            errors={fieldErrors}
            defaultValue={product.unit ?? ""}
          />
        </div>
        <FormSelect
          id="unit_code"
          label={tEInvoice("unitCode")}
          type="hidden"
          data={[
            { id: NO_UNIT_CODE, name: tEInvoice("noUnit") },
            ...UNIT_CODES.map((code) => ({ id: code, name: `${tEInvoice(`units.${code}`)} (${code})` })),
          ]}
          errors={fieldErrors}
          defaultValue={product.unit_code ?? NO_UNIT_CODE}
        />
        <FormSelect
          id="categoryId"
          label={f("category")}
          type="hidden"
          data={[{ id: NO_CATEGORY, name: t("noCategory") }, ...categories.map((c) => ({ id: c.id, name: c.name }))]}
          errors={fieldErrors}
          defaultValue={product.category?.id ?? NO_CATEGORY}
        />
        <div className="flex items-center space-x-2">
          <Checkbox
            id="is_recurring"
            checked={isRecurring}
            onCheckedChange={(checked) => setIsRecurring(checked === true)}
          />
          <Label htmlFor="is_recurring">{f("recurring")}</Label>
        </div>
        {isRecurring && (
          <FormSelect
            id="billing_period"
            label={f("billingPeriod")}
            type="hidden"
            data={[
              { id: "MONTHLY", name: f("period.MONTHLY") },
              { id: "QUARTERLY", name: f("period.QUARTERLY") },
              { id: "ANNUALLY", name: f("period.ANNUALLY") },
              { id: "ONE_TIME", name: f("period.ONE_TIME") },
            ]}
            errors={fieldErrors}
            defaultValue={product.billing_period ?? ""}
          />
        )}
        <FormTextarea
          id="description"
          label={c("description")}
          errors={fieldErrors}
          defaultValue={product.description ?? ""}
        />
        <FormSubmit className="w-full">
          {isLoading ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            c("update")
          )}
        </FormSubmit>
      </form>
    </FormSheetNoTrigger>
  );
};

export default UpdateProductForm;
