"use client";

import { DocumentsDataTable } from "@/app/[locale]/(routes)/documents/components/data-table";
import { BulkUploadModal } from "@/app/[locale]/(routes)/documents/components/bulk-upload-modal";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

interface DocumentsViewProps {
  data: any;
  accountId?: string;
}

const DocumentsView = ({ data, accountId }: DocumentsViewProps) => {
  const router = useRouter();
  const t = useTranslations();

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex justify-between">
          <div>
            <CardTitle
              onClick={() => router.push("/documents")}
              className="cursor-pointer"
            >
              {t("DocumentsPage.title")}
            </CardTitle>
            <CardDescription></CardDescription>
          </div>
          <div className="flex space-x-2">
            {accountId && <BulkUploadModal accountId={accountId} />}
          </div>
        </div>
        <Separator />
      </CardHeader>
      <CardContent>
        {!data || data.length === 0 ? (
          t("CrmPage.related.noDocuments")
        ) : (
          <DocumentsDataTable data={data} />
        )}
      </CardContent>
    </Card>
  );
};

export default DocumentsView;
