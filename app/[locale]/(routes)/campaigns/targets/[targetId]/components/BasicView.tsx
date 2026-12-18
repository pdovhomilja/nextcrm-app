import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import {
  CalendarDays,
  Building2,
  Facebook,
  Instagram,
  Linkedin,
  MoreHorizontal,
  Phone,
  Twitter,
  User,
  Globe,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { isolate } from "@/i18n/isolate";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import Link from "next/link";
import { EnvelopeClosedIcon } from "@radix-ui/react-icons";
import { Badge } from "@/components/ui/badge";
import { EnrichButton } from "./EnrichButton";
import ConvertToDealButton from "./ConvertToDealButton";
import { TargetContactsTable } from "./TargetContactsTable";

interface TargetContact {
  id: string;
  name: string | null;
  email: string | null;
  title: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  source: string;
  enrichStatus: string;
  updatedAt: Date;
}

interface TargetBasicViewProps {
  data: any & { target_contacts?: TargetContact[] };
}

export async function BasicView({ data }: TargetBasicViewProps) {
  const t = await getTranslations("CampaignsPage");
  const td = await getTranslations("CrmDetail");
  const tTable = await getTranslations("DataTable");
  const tSocial = await getTranslations("CrmContactDetail");
  if (!data) return <div>{tTable("errors.targetNotFound")}</div>;

  return (
    <div className="pb-3 space-y-5">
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
              <EnrichButton targetId={data.id} />
              <ConvertToDealButton targetId={data.id} />
              <MoreHorizontal className="h-5 w-5 text-muted-foreground" />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 w-full">
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Building2 className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targets.form.company")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.company || t("targetLists.noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targets.form.position")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.position || t("targetLists.noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Globe className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targets.form.companyWebsite")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.company_website ? (
                      <Link href={data.company_website} target="_blank" className="underline">
                        {data.company_website}
                      </Link>
                    ) : (
                      t("targetLists.noValue")
                    )}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Globe className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targets.form.personalWebsite")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.personal_website ? (
                      <Link href={data.personal_website} target="_blank" className="underline">
                        {data.personal_website}
                      </Link>
                    ) : (
                      t("targetLists.noValue")
                    )}
                  </p>
                </div>
              </div>
            </div>
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targetLists.createdBy")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.crate_by_user?.name || t("targetLists.noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targetLists.createdOn")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.created_on
                      ? formatInAppTimeZone(data.created_on, "YYYY-MM-DD")
                      : t("targetLists.noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("targetDetail.lastUpdated")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.updatedAt
                      ? formatInAppTimeZone(data.updatedAt, "YYYY-MM-DD")
                      : t("targetLists.noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{td("status")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.status ? td("active") : td("inactive")}
                  </p>
                </div>
              </div>
            </div>
            {data.tags && data.tags.length > 0 && (
              <div className="col-span-2 flex flex-col gap-2 mt-2">
                <div>{t("targetDetail.tags")}</div>
                <div className="flex flex-wrap gap-2">
                  {data.tags.map((tag: string) => (
                    <Badge key={tag} variant="outline">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 w-full">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t("targetDetail.contactInfo")}</CardTitle>
          </CardHeader>
          <CardContent className="gap-1">
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.form.email")}</p>
                {data?.email ? (
                  <Link
                    href={`mailto:${data.email}`}
                    className="flex items-center gap-5 text-sm text-muted-foreground"
                  >
                    {data.email}
                    <EnvelopeClosedIcon />
                  </Link>
                ) : (
                  <p className="text-sm text-muted-foreground">N/A</p>
                )}
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Phone className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.form.mobilePhone")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.mobile_phone || t("targetLists.noValue")}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Phone className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.form.officePhone")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.office_phone || t("targetLists.noValue")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{tSocial("socialNetworks")}</CardTitle>
          </CardHeader>
          <CardContent className="gap-1">
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Twitter className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.importDialog.fields.social_x")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_x || t("targetLists.noValue")}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Linkedin className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.importDialog.fields.social_linkedin")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_linkedin || t("targetLists.noValue")}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Instagram className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.importDialog.fields.social_instagram")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_instagram || t("targetLists.noValue")}
                </p>
              </div>
            </div>
            <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
              <Facebook className="mt-px h-5 w-5" />
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">{t("targets.importDialog.fields.social_facebook")}</p>
                <p className="text-sm text-muted-foreground">
                  {data.social_facebook || t("targetLists.noValue")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {data.notes && data.notes.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t("targetDetail.notes")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              {data.notes.map((note: string, index: number) => (
                <p className="text-sm text-muted-foreground" key={index}>
                  {note}
                </p>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {data.target_lists && data.target_lists.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t("targetLists.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {data.target_lists.map((tl: any) => (
                <Badge key={tl.target_list_id} variant="secondary">
                  {tl.target_list?.name}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{t("targetDetail.contacts")}</CardTitle>
        </CardHeader>
        <CardContent>
          <TargetContactsTable
            targetId={data.id}
            contacts={data.target_contacts ?? []}
          />
        </CardContent>
      </Card>
    </div>
  );
}
