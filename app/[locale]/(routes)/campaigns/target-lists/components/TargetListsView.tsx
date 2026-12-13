"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

import { getColumns } from "../table-components/columns";
import { TargetListsDataTable } from "../table-components/data-table";
import { useRouter } from "next/navigation";
import CreateTargetListModal from "@/components/modals/CreateTargetListModal";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

const TargetListsView = ({ data }: any) => {
  const router = useRouter();
  const t = useTranslations("CampaignsPage.targetLists");
  const tAll = useTranslations();
  const columns = useMemo(() => getColumns(tAll), [tAll]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex justify-between">
          <div>
            <CardTitle
              onClick={() => router.push("/campaigns/target-lists")}
              className="cursor-pointer"
            >
              {t("title")}
            </CardTitle>
            <CardDescription></CardDescription>
          </div>
          <div className="flex space-x-2">
            <CreateTargetListModal />
          </div>
        </div>
        <Separator />
      </CardHeader>

      <CardContent>
        {!data || data.length === 0 ? (
          t("empty")
        ) : (
          <TargetListsDataTable data={data} columns={columns} />
        )}
      </CardContent>
    </Card>
  );
};

export default TargetListsView;
