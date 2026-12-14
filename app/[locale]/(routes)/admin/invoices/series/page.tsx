import { getTranslations } from "next-intl/server";
import { prismadb } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SeriesTable } from "./_components/SeriesTable";
import { requireRole } from "@/lib/authz";

export default async function InvoiceSeriesPage() {
  await requireRole(["admin"]);
  const t = await getTranslations("InvoicesAdminPage.series");
  const series = await prismadb.invoice_Series.findMany({
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <SeriesTable series={JSON.parse(JSON.stringify(series))} />
        </CardContent>
      </Card>
    </div>
  );
}
