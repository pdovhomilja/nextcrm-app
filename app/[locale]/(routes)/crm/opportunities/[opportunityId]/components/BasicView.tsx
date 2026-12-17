import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { crm_Opportunities } from "@prisma/client";
import {
  CalendarDays,
  ClipboardList,
  CoinsIcon,
  Combine,
  Landmark,
  List,
  SquareStack,
  Text,
  User,
} from "lucide-react";
import { Clapperboard } from "lucide-react";
import { prismadb } from "@/lib/prisma";
import { getAllCrmData } from "@/actions/crm/get-crm-data";
import { OpportunityDetailActions } from "./OpportunityDetailActions";
import RequestApprovalButton from "./RequestApprovalButton";
import { Badge } from "@/components/ui/badge";
import { convertAmount, getExchangeRates, getDefaultCurrency } from "@/lib/currency";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { isolate } from "@/i18n/isolate";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { getLocale, getTranslations } from "next-intl/server";
import { Decimal } from "@prisma/client/runtime/client";
import { cookies } from "next/headers";
import { serializeDecimals } from "@/lib/serialize-decimals";

interface OppsViewProps {
  data: {
    assigned_sales_stage: { name: string };
    assigned_to_user: { name: string };
    assigned_account: { name: string };
    assigned_type: { name: string };
  } & crm_Opportunities;
}

export async function BasicView({ data }: OppsViewProps) {
  //console.log(data, "data");
  const t = await getTranslations("CrmOpportunityDetail");
  const td = await getTranslations("CrmDetail");
  const tf = await getTranslations("CrmOpportunityForm");
  const tc = await getTranslations("Common");
  const locale = intlLocale(appLocale(await getLocale()));
  const users = await prismadb.users.findMany();
  const crmData = await getAllCrmData();
  const { saleTypes, saleStages, campaigns, currencies } = crmData;
  const cookieStore = await cookies();
  const defaultCurrency = await getDefaultCurrency();
  const displayCurrency = cookieStore.get("display_currency")?.value || defaultCurrency;
  const rates = await getExchangeRates();
  if (!data) return <div>{t("notFound")}</div>;

  const fromCurrency = data.currency || "EUR";
  const budgetAmount = new Decimal(data.budget?.toString() ?? "0");
  const displayBudget = displayCurrency !== fromCurrency
    ? convertAmount(budgetAmount, fromCurrency, displayCurrency, rates)
    : null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex w-full justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              {data.name}
              {data.approval_status === "PENDING" && (
                <Badge variant="secondary">{t("approvalPending")}</Badge>
              )}
              {data.approval_status === "APPROVED" && <Badge>{t("approved")}</Badge>}
              {data.approval_status === "REJECTED" && (
                <Badge variant="destructive" title={data.approval_note ?? undefined}>
                  {t("rejected")}
                </Badge>
              )}
            </CardTitle>
            <CardDescription>{isolate(td("idLabel", { id: data.id }), data.id)}</CardDescription>
          </div>
          <div className="flex items-start gap-2">
          {(data.approval_status === "NONE" ||
            data.approval_status === "REJECTED") && (
            <RequestApprovalButton opportunityId={data.id} />
          )}
          <OpportunityDetailActions
            opportunity={serializeDecimals(data)}
            saleTypes={saleTypes}
            saleStages={saleStages}
            campaigns={campaigns}
            currencies={currencies.map((c: { code: string; name: string; symbol: string }) => ({ code: c.code, name: c.name, symbol: c.symbol }))}
          />
          </div>
        </div>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-1">
        <div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <CoinsIcon className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">
                {t("amount")}
              </p>
              <p className="text-sm text-muted-foreground">
                {displayBudget
                  ? formatCurrency(displayBudget, displayCurrency, locale)
                  : formatCurrency(budgetAmount, fromCurrency, locale)}
              </p>
            </div>
          </div>

          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <SquareStack className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{tf("saleStage")}</p>
              <p className="text-sm text-muted-foreground">
                {data.assigned_sales_stage?.name
                  ? data.assigned_sales_stage?.name
                  : td("notAssigned")}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <Combine className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{tf("nextStep")}</p>
              <p className="text-sm text-muted-foreground">{data.next_step}</p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <ClipboardList className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{td("description")}</p>
              <p className="text-sm text-muted-foreground">
                {data.description}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <User className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{tc("assignedTo")}</p>
              <p className="text-sm text-muted-foreground">
                {data.assigned_to_user.name}
              </p>
            </div>
          </div>
        </div>
        <div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <Landmark className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{t("accountName")}</p>
              <p className="text-sm text-muted-foreground">
                {data.assigned_account?.name
                  ? data.assigned_account?.name
                  : td("notAssigned")}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <CalendarDays className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">
                {t("expectedCloseDate")}
              </p>
              <p className="text-sm text-muted-foreground">
                {data.close_date ? formatInAppTimeZone(data.close_date, "YYYY-MM-DD") : td("notAvailable")}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <CalendarDays className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{t("dateCreated")}</p>
              <p className="text-sm text-muted-foreground">
                {formatInAppTimeZone(data.createdAt, "YYYY-MM-DD")}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{td("createdBy")}</p>
              <p className="text-sm text-muted-foreground">
                {users.find((user) => user.id === data.createdBy)?.name}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <CalendarDays className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{td("lastUpdate")}</p>
              <p className="text-sm text-muted-foreground">
                {formatInAppTimeZone(data.updatedAt, "YYYY-MM-DD")}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{td("lastUpdateBy")}</p>
              <p className="text-sm text-muted-foreground">
                {users.find((user) => user.id === data.updatedBy)?.name}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <List className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{td("type")}</p>
              <p className="text-sm text-muted-foreground">
                {data.assigned_type?.name ? data.assigned_type?.name : td("notAvailable")}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <Landmark className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{t("leadSource")}</p>
              <p className="text-sm text-muted-foreground">
                {t("futureFeature")}
              </p>
            </div>
          </div>
          <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
            <Clapperboard className="mt-px h-5 w-5" />
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">{t("campaign")}</p>
              <p className="text-sm text-muted-foreground">
                {t("futureFeature")}
              </p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
