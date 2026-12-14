import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { getTranslations } from "next-intl/server";
import { getInvoices } from "./data/get-invoices";
import { InvoicesTable } from "./components/invoices-table";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

export default async function InvoicesPage() {
  const t = await getTranslations("InvoicesPage");
  const invoices = await getInvoices();



  return (
    <Container title={t("title")} description={t("description")}>
      <div className="flex justify-end mb-4">
        <Link href="/invoices/new">
          <Button>
            <Plus className="me-2 h-4 w-4" />
            {t("new")}
          </Button>
        </Link>
      </div>
      <InvoicesTable
        invoices={JSON.parse(JSON.stringify(invoices))}

      />
    </Container>
  );
}
