import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { areRemindersOn, getInvoiceById } from "../data/get-invoices";
import { getScheduleFrequency } from "../data/get-schedules";
import { requireAuthenticated } from "@/lib/authz";
import { creditedInvoice } from "@/lib/invoices/credit-note";
import { amountOwed, credited } from "@/lib/invoices/owed";
import { canReadInvoice } from "@/lib/invoices/permissions";
import { invoicePdfLanguage } from "@/lib/invoices/pdf/i18n";
import { vatTreatment, type UnitCode } from "@/lib/invoices/einvoice";
import { VatTreatmentText } from "../components/vat-treatment";
import { StatusBadge } from "../components/status-badge";
import { InvoiceActions } from "./components/invoice-actions";
import { PaymentList } from "./components/payment-list";
import { ActivityLog } from "./components/activity-log";
import { findPlugin } from "@/lib/plugins/registry";
import { getInvoicePanels } from "@/lib/plugins/slots";
import { PluginSlot } from "@/lib/plugins/ui/PluginSlot";
import { PluginPageActionButton } from "@/app/[locale]/(routes)/p/_components/PluginPageActionButton";
import { Decimal } from "@prisma/client/runtime/client";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { formatInAppTimeZone } from "@/i18n/time-zone";

interface Props {
  params: Promise<{ invoiceId: string }>;
}

export default async function InvoiceDetailPage({ params }: Props) {
  const { invoiceId } = await params;
  const locale = await getLocale();
  const t = await getTranslations("InvoicesPage");
  const td = await getTranslations("InvoiceDetail");
  const tEInvoice = await getTranslations("EInvoice");
  const user = await requireAuthenticated();
  const invoice = await getInvoiceById(invoiceId);

  if (!invoice) {
    notFound();
  }

  const money = (amount: { toString(): string }) =>
    formatCurrency(new Decimal(amount.toString()), invoice.currency, intlLocale(appLocale(locale)));

  const billing =
    (invoice.billingSnapshot as Record<string, string> | null) ?? {};
  const accountEmail =
    (invoice.account as { email?: string } | null)?.email ?? undefined;
  const showReminders =
    invoice.type === "INVOICE" &&
    (invoice.reminderCount > 0 || invoice.remindersPaused || (await areRemindersOn()));

  const original = creditedInvoice(invoice);

  // The stored balance does not include credit notes. In another currency they are not known, so the balance stays
  const credit = credited(invoice);
  const balance = (credit?.gt(0) ? (amountOwed(invoice) ?? 0) : invoice.balanceDue).toString();

  const scheduleFrequency = invoice.scheduleId ? await getScheduleFrequency(invoice.scheduleId) : null;

  const panels = await getInvoicePanels(invoice, user);
  // What a plugin did has no user as its actor
  const activity = invoice.activity.map((a) => {
    const pluginId = (a.meta as { pluginId?: string } | null)?.pluginId;
    return a.actor || !pluginId ? a : { ...a, actor: { name: findPlugin(pluginId)?.definition.name ?? pluginId } };
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">
            {invoice.number ?? t("status.DRAFT")}
          </h1>
          <Badge variant="secondary">{t(`types.${invoice.type}`)}</Badge>
          <StatusBadge status={invoice.status} />
        </div>
        <InvoiceActions
          invoiceId={invoice.id}
          status={invoice.status}
          balanceDue={balance}
          currency={invoice.currency}
          accountEmail={accountEmail}
          remindersPaused={showReminders ? invoice.remindersPaused : undefined}
        />
      </div>

      <Separator />

      {/* Two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Customer & dates */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{td("details")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">
                {t("table.account")}
              </span>
              <span className="font-medium">
                {invoice.account?.name ?? "-"}
              </span>
            </div>
            {billing.street && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">{td("address")}</span>
                <span>
                  {billing.street}
                  {billing.city ? `, ${billing.city}` : ""}
                  {billing.zip ? ` ${billing.zip}` : ""}
                </span>
              </div>
            )}
            {original && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">
                  {t("form.originalInvoice")}
                </span>
                <span>
                  {canReadInvoice(original, user) ? (
                    <Link href={`/invoices/${original.id}`} className="text-primary hover:underline">
                      {original.number}
                    </Link>
                  ) : (
                    original.number
                  )}
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">
                {t("table.issueDate")}
              </span>
              <span>{invoice.issueDate?.toISOString().slice(0, 10) ?? "-"}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">
                {t("table.dueDate")}
              </span>
              <span>{invoice.dueDate?.toISOString().slice(0, 10) ?? "-"}</span>
            </div>
            {invoice.variableSymbol && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">
                  {t("form.variableSymbol")}
                </span>
                <span>{invoice.variableSymbol}</span>
              </div>
            )}
            {invoice.series && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">
                  {t("form.series")}
                </span>
                <span>{invoice.series.name}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">
                {t("form.pdfLanguage")}
              </span>
              <span>{t(`pdfLanguages.${invoicePdfLanguage(invoice)}`)}</span>
            </div>
            {invoice.scheduledFor && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">
                  {t("recurring.schedule")}
                </span>
                <span>
                  {scheduleFrequency && (
                    <>
                      <Link
                        href={`/invoices/recurring/${invoice.scheduleId}`}
                        className="text-primary hover:underline"
                      >
                        {t(`recurring.frequencies.${scheduleFrequency}`)}
                      </Link>
                      {" · "}
                    </>
                  )}
                  {invoice.scheduledFor.toISOString().slice(0, 10)}
                </span>
              </div>
            )}
            {showReminders && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">
                  {t("reminders.title")}
                </span>
                <span>
                  {invoice.reminderCount > 0
                    ? t("reminders.sent", {
                        count: invoice.reminderCount,
                        date: formatInAppTimeZone(invoice.lastReminderAt, "YYYY-MM-DD"),
                      })
                    : t("reminders.none")}
                  {invoice.remindersPaused && (
                    <Badge variant="secondary" className="ms-2">
                      {t("reminders.paused")}
                    </Badge>
                  )}
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Totals */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{td("financialSummary")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">{t("totals.subtotal")}</span>
              <span className="font-mono">
                {money(invoice.subtotal.toString())}
              </span>
            </div>
            {parseFloat(invoice.discountTotal.toString()) > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">{t("totals.discount")}</span>
                <span className="font-mono text-red-600">
                  -
                  {money(invoice.discountTotal.toString())}
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">{td("vat")}</span>
              <span className="font-mono">
                {money(invoice.vatTotal.toString())}
              </span>
            </div>
            <Separator />
            <div className="grid grid-cols-2 gap-2 font-semibold">
              <span>{td("grandTotal")}</span>
              <span className="font-mono">
                {money(invoice.grandTotal.toString())}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <span className="text-muted-foreground">{t("status.PAID")}</span>
              <span className="font-mono text-green-600">
                {money(invoice.paidTotal.toString())}
              </span>
            </div>
            {credit?.gt(0) && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-muted-foreground">{td("credited")}</span>
                <span className="font-mono text-green-600">{money(credit)}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 font-semibold">
              <span>{td("balanceDue")}</span>
              <span className="font-mono">
                {money(balance)}
              </span>
            </div>
            {invoice.bankName && (
              <>
                <Separator />
                <div className="grid grid-cols-2 gap-2">
                  <span className="text-muted-foreground">{td("bank")}</span>
                  <span>{invoice.bankName}</span>
                </div>
                {invoice.iban && (
                  <div className="grid grid-cols-2 gap-2">
                    <span className="text-muted-foreground">{t("form.iban")}</span>
                    <span className="font-mono text-xs">{invoice.iban}</span>
                  </div>
                )}
                {invoice.swift && (
                  <div className="grid grid-cols-2 gap-2">
                    <span className="text-muted-foreground">{t("form.swift")}</span>
                    <span className="font-mono text-xs">
                      {invoice.swift}
                    </span>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Line Items */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {t("form.lineItems")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">#</TableHead>
                <TableHead>{t("form.description")}</TableHead>
                <TableHead className="text-end">
                  {t("form.quantity")}
                </TableHead>
                <TableHead className="text-end">
                  {t("form.unitPrice")}
                </TableHead>
                <TableHead className="text-end">
                  {t("form.discount")}
                </TableHead>
                <TableHead className="text-end">
                  {t("form.taxRate")}
                </TableHead>
                <TableHead className="text-end">
                  {t("form.total")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoice.lineItems.map((li, idx) => (
                <TableRow key={li.id}>
                  <TableCell className="text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell>
                    <div>
                      <span className="font-medium">{li.description}</span>
                      {li.product && (
                        <span className="text-xs text-muted-foreground ms-2">
                          ({li.product.name})
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {li.quantity.toString()}
                    {li.unitCode && (
                      <div className="font-sans text-xs text-muted-foreground">
                        {tEInvoice(`units.${li.unitCode as UnitCode}`)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-end font-mono">
                    {money(li.unitPrice.toString())}
                  </TableCell>
                  <TableCell className="text-end">
                    {parseFloat(li.discountPercent.toString()) > 0
                      ? `${li.discountPercent}%`
                      : "-"}
                  </TableCell>
                  <TableCell className="text-end">
                    {li.taxRate
                      ? `${li.taxRate.name} (${li.taxRate.rate}%)`
                      : "-"}
                    {/* Issuing copies it from the tax rate; after that, a change of the rate does not count */}
                    <VatTreatmentText
                      {...vatTreatment(invoice.status === "DRAFT" ? li : { ...li, taxRate: null })}
                    />
                  </TableCell>
                  <TableCell className="text-end font-mono font-medium">
                    {money(li.lineTotal.toString())}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Notes */}
      {(invoice.publicNotes || invoice.internalNotes) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {invoice.publicNotes && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {t("form.publicNotes")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap">
                  {invoice.publicNotes}
                </p>
              </CardContent>
            </Card>
          )}
          {invoice.internalNotes && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {t("form.internalNotes")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap">
                  {invoice.internalNotes}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Payments */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{td("payments")}</CardTitle>
        </CardHeader>
        <CardContent>
          <PaymentList
            payments={JSON.parse(JSON.stringify(invoice.payments))}
            currency={invoice.currency}
            locale={locale}
            canDelete={user.role === "admin"}
          />
        </CardContent>
      </Card>

      {panels.map(({ plugin, panel }) => (
        <PluginSlot key={`${plugin.definition.id}:${panel.id}`} plugin={plugin} actor={{ type: "user", userId: user.id, role: user.role }}
          render={(ctx) => panel.component({ invoiceId: invoice.id, ctx,
            actionButton: (b) => <PluginPageActionButton key={`${b.action}:${JSON.stringify(b.input)}`} pluginId={plugin.definition.id} invoiceId={invoice.id} {...b} /> })} />
      ))}

      {/* Activity */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{td("activity")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActivityLog
            activities={JSON.parse(JSON.stringify(activity))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
