"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { InvoicesTable } from "@/app/[locale]/(routes)/invoices/components/invoices-table";
import { useTranslations } from "next-intl";

interface InvoicesViewProps {
  data: any;
  accountId?: string;
}

const InvoicesView = ({
  data,
  accountId,
}: InvoicesViewProps) => {
  const router = useRouter();
  const t = useTranslations();

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex justify-between">
          <div>
            <CardTitle
              onClick={() => router.push("/invoices")}
              className="cursor-pointer"
            >
              {t("InvoicesPage.title")}
            </CardTitle>
            <CardDescription></CardDescription>
          </div>
          {accountId && (
            <Link href={`/invoices/new?accountId=${accountId}`}>
              <Button size="sm">
                <Plus className="me-2 h-4 w-4" />
                {t("CrmPage.related.newInvoice")}
              </Button>
            </Link>
          )}
        </div>
        <Separator />
      </CardHeader>
      <CardContent>
        {!data || data.length === 0 ? (
          t("CrmPage.related.noInvoices")
        ) : (
          <InvoicesTable
            invoices={data}
          />
        )}
      </CardContent>
    </Card>
  );
};

export default InvoicesView;
