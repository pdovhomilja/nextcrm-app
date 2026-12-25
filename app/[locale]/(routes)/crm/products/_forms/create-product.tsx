"use client";

import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { crm_ProductCategories } from "@prisma/client";

import { useAction } from "@/hooks/use-action";
import { createProduct } from "@/actions/crm/products/create-product";

import { FormInput } from "@/components/form/form-input";
import FormSheet from "@/components/sheets/form-sheet";
import { FormSubmit } from "@/components/form/form-submit";
import { FormTextarea } from "@/components/form/form-textarea";
import { FormSelect } from "@/components/form/from-select";
import { NO_UNIT_CODE, UNIT_CODES, type UnitCode } from "@/lib/invoices/einvoice";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

const CreateProductForm = ({
  categories,
  currencies = [],
}: {
  categories: crm_ProductCategories[];
  currencies?: { code: string; name: string; symbol: string }[];
}) => {
  const router = useRouter();
  const t = useTranslations("ProductsPage");
  const f = useTranslations("ProductsPage.form");
  const c = useTranslations("Common");
  const tEInvoice = useTranslations("EInvoice");
  const closeRef = useRef<HTMLButtonElement>(null);
  const [isRecurring, setIsRecurring] = useState(false);

  const { execute, fieldErrors, isLoading } = useAction(createProduct, {
    onSuccess: () => {
      toast.success(f("createSuccess"));
      closeRef.current?.click();
      router.refresh();
    },
    onError: (error) => {
      toast.error(error);
    },
  });

  const onAction = async (formData: FormData) => {
    const name = formData.get("name") as string;
    const sku = (formData.get("sku") as string) || undefined;
    const type = formData.get("type") as "PRODUCT" | "SERVICE";
    const status = formData.get("status") as "DRAFT" | "ACTIVE" | "ARCHIVED";
    const unit_price = formData.get("unit_price") as string;
    const unit_cost = (formData.get("unit_cost") as string) || undefined;
    const currency = formData.get("currency") as string;
    const tax_rate = (formData.get("tax_rate") as string) || undefined;
    const unit = (formData.get("unit") as string) || undefined;
    const unitCode = formData.get("unit_code") as UnitCode | typeof NO_UNIT_CODE;
    const unit_code = unitCode !== NO_UNIT_CODE ? unitCode : null;
    const categoryId = (formData.get("categoryId") as string) || undefined;
    const description = (formData.get("description") as string) || undefined;
    const billing_period = isRecurring
      ? ((formData.get("billing_period") as string) as
          | "MONTHLY"
          | "QUARTERLY"
          | "ANNUALLY"
          | "ONE_TIME"
          | undefined)
      : undefined;

    await execute({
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

  return (
    <FormSheet
      trigger={"+"}
      title={f("createTitle")}
      description={f("createDescription")}
      onClose={closeRef}
    >
      <form action={onAction} className="space-y-4">
        <FormInput
          id="name"
          label={f("name")}
          type="text"
          errors={fieldErrors}
        />
        <FormInput
          id="sku"
          label={f("sku")}
          type="text"
          errors={fieldErrors}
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
          defaultValue="DRAFT"
        />
        <div className="grid grid-cols-2 gap-4">
          <FormInput
            id="unit_price"
            label={f("unitPrice")}
            type="text"
            errors={fieldErrors}
          />
          <FormInput
            id="unit_cost"
            label={f("unitCost")}
            type="text"
            errors={fieldErrors}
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
        />
        <div className="grid grid-cols-2 gap-4">
          <FormInput
            id="tax_rate"
            label={f("taxRate")}
            type="text"
            errors={fieldErrors}
          />
          <FormInput
            id="unit"
            label={f("unit")}
            type="text"
            errors={fieldErrors}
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
          defaultValue={NO_UNIT_CODE}
        />
        <FormSelect
          id="categoryId"
          label={f("category")}
          type="hidden"
          data={categories.map((c) => ({ id: c.id, name: c.name }))}
          errors={fieldErrors}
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
          />
        )}
        <FormTextarea
          id="description"
          label={c("description")}
          errors={fieldErrors}
        />
        <FormSubmit className="w-full">
          {isLoading ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            c("create")
          )}
        </FormSubmit>
      </form>
    </FormSheet>
  );
};

export default CreateProductForm;
