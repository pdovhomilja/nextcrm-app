"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { removeTargetFromList } from "@/actions/crm/target-lists/remove-target-from-list";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { CalendarDays, Trash2, User, Users } from "lucide-react";
import { format } from "date-fns";
import Link from "next/link";
import AddTargetToListModal from "@/components/modals/AddTargetToListModal";
import ExportTargetsButton from "@/components/campaigns/ExportTargetsButton";
import { useLocale, useTranslations } from "next-intl";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { listErrorText } from "@/lib/list-action-error";

interface TargetListBasicViewProps {
  data: any;
}

export function BasicView({ data }: TargetListBasicViewProps) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("CampaignsPage.targetLists");
  const tTable = useTranslations("DataTable");
  const [addOpen, setAddOpen] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  if (!data) return <div>{t("notFound")}</div>;

  const existingTargetIds: string[] = (data.targets ?? []).map((row: any) => row.target_id);

  const handleRemove = async (targetId: string) => {
    setRemovingId(targetId);
    const result = await removeTargetFromList(data.id, targetId);
    setRemovingId(null);
    if (result.error) {
      toast.error(listErrorText(tTable, result.error));
      return;
    }
    toast.success(t("removed"));
    router.refresh();
  };

  return (
    <div className="pb-3 space-y-5">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex w-full justify-between">
            <div>
              <CardTitle>{data.name}</CardTitle>
              <CardDescription>{t("id")} <bdi>{data.id}</bdi></CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 w-full">
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Users className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tTable("columns.description")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.description || t("noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <Users className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{tTable("columns.status")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.status ? tTable("active") : tTable("inactive")}
                  </p>
                </div>
              </div>
            </div>
            <div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <User className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("createdBy")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.crate_by_user?.name || t("noValue")}
                  </p>
                </div>
              </div>
              <div className="-mx-2 flex items-start space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground">
                <CalendarDays className="mt-px h-5 w-5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium leading-none">{t("createdOn")}</p>
                  <p className="text-sm text-muted-foreground">
                    {data.created_on
                      ? format(new Date(data.created_on), "MMM dd yyyy", { locale: dateFnsLocale(locale) })
                      : t("noValue")}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t("targets", { count: data.targets?.length || 0 })}</CardTitle>
            <div className="flex items-center gap-2">
              <ExportTargetsButton
                getTargets={() =>
                  (data.targets ?? [])
                    .map((row: any) => row.target)
                    .filter(Boolean)
                }
                filenameBase={`${(data.name || "target-list")
                  .replace(/[^a-z0-9-_]+/gi, "-")
                  .toLowerCase()}-targets`}
                disabled={!data.targets || data.targets.length === 0}
              />
              <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>
                {t("addTarget")}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {!data.targets || data.targets.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noTargets")}</p>
          ) : (
            <div className="space-y-2">
              {data.targets.map((row: any) => (
                <div
                  key={row.target_id}
                  className="-mx-2 flex items-center space-x-4 rounded-md p-2 transition-all hover:bg-accent hover:text-accent-foreground"
                >
                  <User className="h-4 w-4 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/campaigns/targets/${row.target?.id}`}
                      className="text-sm font-medium hover:underline"
                    >
                      {row.target?.first_name} {row.target?.last_name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      <bdi>{row.target?.email || row.target?.mobile_phone || t("noContactInfo")}</bdi>
                    </p>
                  </div>
                  {row.target?.company && (
                    <Badge variant="outline">{row.target.company}</Badge>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                    disabled={removingId === row.target_id}
                    onClick={() => handleRemove(row.target_id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <AddTargetToListModal
        targetListId={data.id}
        existingTargetIds={existingTargetIds}
        open={addOpen}
        onOpenChange={setAddOpen}
      />
    </div>
  );
}
