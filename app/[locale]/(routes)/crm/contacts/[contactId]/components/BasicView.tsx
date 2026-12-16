import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { isolate } from "@/i18n/isolate";
import {
  CalendarDays,
  CoinsIcon,
  Facebook,
  Instagram,
  LayoutGrid,
  Linkedin,
  Twitter,
  User,
  Youtube,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { prismadb } from "@/lib/prisma";
import Link from "next/link";
import { EnvelopeClosedIcon } from "@radix-ui/react-icons";
import { Badge } from "@/components/ui/badge";
import { EnrichButton } from "./EnrichButton";
import { ContactDetailActions } from "./ContactDetailActions";
import { getAllCrmData } from "@/actions/crm/get-crm-data";

interface OppsViewProps {
  data: any;
}

export async function BasicView({ data }: OppsViewProps) {
  //console.log(data, "data");
  const users = await prismadb.users.findMany();
  const t = await getTranslations("CrmContactDetail");
  const td = await getTranslations("CrmDetail");
  const tf = await getTranslations("CrmContactForm");
  const tc = await getTranslations("Common");
  const crmData = await getAllCrmData();
  const contactTypes = crmData.contactTypes;
  if (!data) return <div>{t("notFound")}</div>;
  return (
    <div className="pb-3 space-y-5">
      {/*      <pre>{JSON.stringify(data, null, 2)}</pre> */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex w-full justify-between">
            <div>
              <CardTitle>
                {data.first_name} {data.last_name}
              </CardTitle>
              <CardDescription>{isolate(td("idLabel", { id: data.id }), data.id)}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <EnrichButton
                contactId={data.id}
                contactEmail={data.email ?? null}
                contactCurrentData={{
                  position:         data.position ?? null,
                  website:          data.website ?? null,
                  social_linkedin:  data.social_linkedin ?? null,
                  social_twitter:   data.social_twitter ?? null,
                  social_facebook:  data.social_facebook ?? null,
                  social_instagram: data.social_instagram ?? null,
                  description:      data.description ?? null,
                  office_phone:     data.office_phone ?? null,
                  mobile_phone:     data.mobile_phone ?? null,
                }}
              />
              <ContactDetailActions contact={data} contactTypes={contactTypes} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 w-full ">
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("account")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.assigned_accounts?.name}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tf("position")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.position ? data.position : td("notAvailable")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("birthday")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.birthday
                      ? formatInAppTimeZone(data.birthday, "YYYY-MM-DD")
                      : td("notAvailable")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("description")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.description ? data.description : td("notAvailable")}
                  </p>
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
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("status")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.status ? td("active") : td("inactive")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("type")}</p>
                  <p className="text-sm text-muted-foreground">{data.contact_type?.name ?? "—"}</p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("memberOf")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.member_of}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CoinsIcon className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("industry")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.industry}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <div>{t("tags")}</div>
              <div className="flex flex-wrap gap-2">
                {data.tags.map((tag: string) => (
                  <Badge key={tag} variant={"outline"}>
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-3 w-full">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t("contactsCard")}</CardTitle>
          </CardHeader>
          <CardContent className="gap-1">
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("email")}</p>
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
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("personalEmail")}</p>
                {data?.personal_email ? (
                  <Link
                    href={`mailto:${data.personal_email}`}
                    className="flex items-center  gap-5 text-sm text-muted-foreground"
                  >
                    {data.personal_email}
                    <EnvelopeClosedIcon />
                  </Link>
                ) : null}
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("officePhone")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.office_phone}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("mobilePhone")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.mobile_phone}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("website")}</p>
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
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("billingCountry")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.billing_country}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t("socialNetworks")}</CardTitle>
          </CardHeader>
          <CardContent className="gap-1">
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Twitter className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("twitter")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_twitter}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Facebook className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("facebook")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_facebook}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Linkedin className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("linkedin")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_linkedin}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <LayoutGrid className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("skype")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_skype}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Instagram className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("instagram")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_instagram}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Youtube className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("youtube")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_youtube}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <LayoutGrid className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{tf("tiktok")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_tiktok}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      <div>
        {
          //TODO: Add notes functionality
          //TODO: Delete notes functionality
        }
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t("notes")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              {data.notes.map((note: string) => (
                <p className="text-sm text-muted-foreground" key={note}>
                  {note}
                </p>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
