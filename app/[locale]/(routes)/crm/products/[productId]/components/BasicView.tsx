import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Package,
  Tag,
  List,
  FileText,
  CoinsIcon,
  CalendarDays,
  User,
  Repeat,
  Percent,
  Ruler,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { UnitCode } from "@/lib/invoices/einvoice";
import { Decimal } from "@prisma/client/runtime/client";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { formatInAppTimeZone } from "@/i18n/time-zone";

interface BasicViewProps {
  data: {
    id: string;
    name: string;
    sku: string | null;
    type: string;
    status: string;
    description: string | null;
    unit_price: number;
    unit_cost: number | null;
    currency: string;
    tax_rate: number | null;
    unit: string | null;
    unit_code: string | null;
    is_recurring: boolean;
    billing_period: string | null;
    category: { id: string; name: string } | null;
    created_by_user: { id: string; name: string | null } | null;
    createdAt: Date;
    updatedAt: Date;
  };
}

const statusVariant: Record<string, "default" | "secondary" | "destructive"> = {
  DRAFT: "secondary",
  ACTIVE: "default",
  ARCHIVED: "destructive",
};

export function BasicView({ data }: BasicViewProps) {
  const t = useTranslations("ProductsPage");
  const tp = useTranslations("CrmProductDetail");
  const td = useTranslations("CrmDetail");
  const tEInvoice = useTranslations("EInvoice");
  const locale = intlLocale(appLocale(useLocale()));
  const formatDate = (date: Date | null | undefined) =>
    date ? formatInAppTimeZone(date, "YYYY-MM-DD") : td("notAvailable");

  const formatValue = (value: number | null | undefined) =>
    value != null
      ? formatCurrency(new Decimal(value.toString()), data.currency || "EUR", locale)
      : td("notAvailable");

  const marginPercentage =
    data.unit_price > 0 && data.unit_cost != null
      ? (((data.unit_price - data.unit_cost) / data.unit_price) * 100).toFixed(1)
      : null;

  return (
    <div className="pb-3 space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Product Information */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex w-full justify-between items-start">
              <CardTitle>{tp("productInformation")}</CardTitle>
              <Badge variant={statusVariant[data.status] ?? "secondary"}>
                {t(`status.${data.status}`)}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Package className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.name")}</p>
                  <p className="text-sm text-muted-foreground">{data.name}</p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Tag className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.sku")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.sku ?? td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <List className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.type")}</p>
                  <p className="text-sm text-muted-foreground">
                    {t(`type.${data.type}`)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <List className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.category")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.category?.name ?? td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <FileText className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("description")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.description ?? td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("createdBy")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.created_by_user?.name ?? td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("created")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.createdAt)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("lastUpdate")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.updatedAt)}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Pricing */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{tp("pricing")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.unitPrice")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatValue(data.unit_price)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.unitCost")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatValue(data.unit_cost)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Percent className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tp("margin")}</p>
                  <p className="text-sm text-muted-foreground">
                    {marginPercentage != null ? `${marginPercentage}%` : td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Percent className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.taxRate")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.tax_rate != null ? `${data.tax_rate}%` : td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Ruler className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("form.unit")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.unit ?? td("notAvailable")}
                  </p>
                  {data.unit_code && (
                    <p className="text-xs text-muted-foreground">
                      {tEInvoice("unitCode")}: {tEInvoice(`units.${data.unit_code as UnitCode}`)} ({data.unit_code})
                    </p>
                  )}
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Repeat className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tp("recurring")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.is_recurring ? tp("yes") : tp("no")}
                  </p>
                </div>
              </div>

              {data.is_recurring && data.billing_period && (
                <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                  <Repeat className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">
                      {t("form.billingPeriod")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t(`form.period.${data.billing_period}`)}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
