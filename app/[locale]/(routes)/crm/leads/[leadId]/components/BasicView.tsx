import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isolate } from "@/i18n/isolate";
import { crm_Opportunities } from "@prisma/client";
import {
  CalendarDays,
  ClipboardList,
  CoinsIcon,
  Combine,
  File,
  Globe,
  Globe2,
  Landmark,
  List,
  Medal,
  Percent,
  Phone,
  SquareStack,
  Text,
  User,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { Clapperboard } from "lucide-react";
import { prismadb } from "@/lib/prisma";
import Link from "next/link";
import { EnvelopeClosedIcon, LightningBoltIcon } from "@radix-ui/react-icons";
import { LucideLandmark } from "lucide-react";
import { LeadDetailActions } from "./LeadDetailActions";
import ConvertToDealButton from "./ConvertToDealButton";
import { getAllCrmData } from "@/actions/crm/get-crm-data";

interface OppsViewProps {
  data: any;
}

export async function BasicView({ data }: OppsViewProps) {
  //console.log(data, "data");
  const t = await getTranslations("CrmLeadDetail");
  const td = await getTranslations("CrmDetail");
  const tf = await getTranslations("CrmLeadForm");
  const tc = await getTranslations("Common");
  const users = await prismadb.users.findMany();
  const crmData = await getAllCrmData();
  const { leadSources, leadStatuses, leadTypes } = crmData;
  if (!data) return <div>{t("notFound")}</div>;
  return (
    <div className="pb-3 space-y-5">
      {/*      <pre>{JSON.stringify(data, null, 2)}</pre> */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex w-full justify-between">
            <div>
              <CardTitle>
                {data.firstName} {data.lastName}
              </CardTitle>
              <CardDescription>{isolate(td("idLabel", { id: data.id }), data.id)}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <ConvertToDealButton
                leadId={data.id}
                opportunityId={data.converted_opportunity?.deletedAt ? undefined : data.converted_opportunity?.id}
                canOpenDeal={data.canOpenDeal}
              />
              <LeadDetailActions
                lead={data}
                leadSources={leadSources}
                leadStatuses={leadStatuses}
                leadTypes={leadTypes}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 w-full gap-5 ">
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("name")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.firstName} {data.lastName}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Landmark className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("companyName")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.company}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Medal className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("jobTitle")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.jobTitle ? data.jobTitle : td("notAvailable")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <File className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("description")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.description}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start justify-between space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <div className="flex mt-px gap-5">
                  <EnvelopeClosedIcon className="mt-px h-5 w-5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium leading-none">{td("email")}</p>
                    {data?.email ? (
                      <Link
                        href={`mailto:${data.email}`}
                        className="flex items-center  gap-5 text-sm text-muted-foreground"
                      >
                        {data.email}
                        <EnvelopeClosedIcon />
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Globe2 className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("website")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data?.website ? (
                      <Link href={data.website}>{data.website}</Link>
                    ) : (
                      td("notAvailable")
                    )}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Phone className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("phone")}</p>
                  <p className="text-sm text-muted-foreground">{data.phone}</p>
                </div>
              </div>
            </div>
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tc("assignedTo")}</p>
                  <p className="text-sm text-muted-foreground">
                    {users.find((user) => user.id === data.assigned_to)?.name}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("created")}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatInAppTimeZone(data.created_on, "YYYY-MM-DD")}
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
                <LightningBoltIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("status")}</p>
                  <p className="text-sm text-muted-foreground">{data.lead_status?.name ?? "—"}</p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("type")}</p>
                  <p className="text-sm text-muted-foreground">{data.lead_type?.name ?? "—"}</p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("leadSource")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.lead_source?.name ?? "—"}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("referredBy")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.refered_by}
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
