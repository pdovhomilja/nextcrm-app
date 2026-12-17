import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CalendarDays,
  CoinsIcon,
  FileText,
  List,
  User,
  Building2,
  Bell,
  PenLine,
} from "lucide-react";
import Link from "next/link";
import { prismadb } from "@/lib/prisma";
import { formatCurrency as formatCurrencyUtil } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { isolate } from "@/i18n/isolate";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { getLocale, getTranslations } from "next-intl/server";
import { Decimal } from "@prisma/client/runtime/client";

interface BasicViewProps {
  data: any;
}

const statusVariant: Record<string, "default" | "secondary" | "destructive"> = {
  NOTSTARTED: "secondary",
  INPROGRESS: "default",
  SIGNED: "destructive",
};

export async function BasicView({ data }: BasicViewProps) {
  const t = await getTranslations("CrmContractDetail");
  const tcs = await getTranslations("CrmPage");
  const td = await getTranslations("CrmDetail");
  const tf = await getTranslations("CrmContractForm");
  const tc = await getTranslations("Common");
  const locale = intlLocale(appLocale(await getLocale()));
  const users = await prismadb.users.findMany();

  if (!data) return <div>{t("notFound")}</div>;

  const formatDate = (date: Date | null | undefined) =>
    date ? formatInAppTimeZone(date, "YYYY-MM-DD") : td("notAvailable");

  const formatValue = (value: number | string | null | undefined) =>
    value != null
      ? formatCurrencyUtil(new Decimal(value.toString()), data.currency || "EUR", locale)
      : td("notAvailable");

  return (
    <div className="pb-3 space-y-5">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex w-full justify-between items-start">
            <div>
              <CardTitle>{data.title}</CardTitle>
              <CardDescription>{isolate(td("idLabel", { id: data.id }), data.id)}</CardDescription>
            </div>
            <Badge variant={statusVariant[data.status] ?? "secondary"}>
              {tcs(`contracts.status.${data.status}`)}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 w-full gap-5">
            {/* Left column */}
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("value")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatValue(data.value)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <List className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("type")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.type ?? td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("startDate")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.startDate)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("endDate")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.endDate)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Bell className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">
                    {tf("renewalReminderDate")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.renewalReminderDate)}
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
            </div>

            {/* Right column */}
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <PenLine className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">
                    {tf("customerSignedDate")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.customerSignedDate)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <PenLine className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">
                    {tf("companySignedDate")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.companySignedDate)}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Building2 className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">
                    {tf("account")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {data.assigned_account ? (
                      <Link
                        href={`/crm/accounts/${data.assigned_account.id}`}
                        className="underline hover:text-foreground"
                      >
                        {data.assigned_account.name}
                      </Link>
                    ) : (
                      td("notAvailable")
                    )}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tc("assignedTo")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.assigned_to_user?.name ?? td("notAvailable")}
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
                  <p className="text-sm font-medium leading-none">{td("createdBy")}</p>
                  <p className="text-sm text-muted-foreground">
                    {users.find((user) => user.id === data.createdBy)?.name ??
                      td("notAvailable")}
                  </p>
                </div>
              </div>

              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("lastUpdate")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDate(data.updatedAt)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("lastUpdateBy")}</p>
                  <p className="text-sm text-muted-foreground">
                    {users.find((user) => user.id === data.updatedBy)?.name ??
                      td("notAvailable")}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
