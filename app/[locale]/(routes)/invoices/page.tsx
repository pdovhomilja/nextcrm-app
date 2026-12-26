import Container from "@/app/[locale]/(routes)/components/ui/Container";
import { getFormatter, getTranslations } from "next-intl/server";
import { getInvoiceAging, getInvoices } from "./data/get-invoices";
import { ExportEInvoicesDialog } from "./components/export-e-invoices-dialog";
import { InvoicesTable } from "./components/invoices-table";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Plus, Repeat } from "lucide-react";
import { AGING_BUCKETS } from "@/lib/invoices/aging";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default async function InvoicesPage() {
  const t = await getTranslations("InvoicesPage");
  const [invoices, aging, format] = await Promise.all([
    getInvoices(),
    getInvoiceAging(new Date()),
    getFormatter(),
  ]);

  return (
    <Container title={t("title")} description={t("description")}>
      <div className="flex flex-wrap justify-end gap-2 mb-4">
        <ExportEInvoicesDialog />
        <Button variant="outline" asChild>
          <Link href="/invoices/recurring">
            <Repeat className="me-2 h-4 w-4" />
            {t("recurring.title")}
          </Link>
        </Button>
        <Link href="/invoices/new">
          <Button>
            <Plus className="me-2 h-4 w-4" />
            {t("new")}
          </Button>
        </Link>
      </div>
      {aging.length > 0 && (
        <section aria-labelledby="receivables-aging-title" className="mb-6 rounded-md border p-4">
          <h2 id="receivables-aging-title" className="font-semibold">{t("aging.title")}</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("aging.currency")}</TableHead>
                {AGING_BUCKETS.map(bucket => (
                  <TableHead key={bucket} className="text-end">{t(`aging.${bucket}`)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {aging.map(({ currency, balances }) => (
                <TableRow key={currency}>
                  <TableHead scope="row">{currency}</TableHead>
                  {balances.map((balance, index) => (
                    <TableCell key={AGING_BUCKETS[index]} className="text-end tabular-nums">
                      {balance === null ? "—" : format.number(Number(balance), {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
      <InvoicesTable
        invoices={JSON.parse(JSON.stringify(invoices))}

      />
    </Container>
  );
}
