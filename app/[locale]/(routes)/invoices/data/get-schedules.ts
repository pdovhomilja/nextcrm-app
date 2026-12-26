import { prismadb } from "@/lib/prisma";
import { requireAuthenticated } from "@/lib/authz";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { OWED } from "@/lib/invoices/owed";
import { scheduleAmounts, type ScheduleProblem } from "@/lib/invoices/schedules";

export async function getSchedules() {
  const user = await requireAuthenticated();
  const schedules = await prismadb.invoice_Schedules.findMany({
    where: { AND: [{ deletedAt: null }, invoiceReadScopeWhere(user)] },
    orderBy: [{ nextRunDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    include: { account: { select: { name: true } }, lineItems: { include: { taxRate: true } } },
  });
  return schedules.map(({ lineItems, lastProblem, ...schedule }) => ({
    ...schedule,
    lastProblem: lastProblem as ScheduleProblem | null,
    grandTotal: scheduleAmounts(lineItems).totals.grandTotal.toString(),
  }));
}

export async function getScheduleById(id: string) {
  const user = await requireAuthenticated();
  const schedule = await prismadb.invoice_Schedules.findFirst({
    where: { AND: [{ id, deletedAt: null }, invoiceReadScopeWhere(user)] },
    include: {
      account: { select: { id: true, name: true } },
      series: { select: { id: true, name: true } },
      lineItems: { include: { taxRate: true }, orderBy: { position: "asc" } },
      invoices: {
        where: invoiceReadScopeWhere(user),
        orderBy: { scheduledFor: "desc" },
        include: {
          account: { select: { id: true, name: true } }, series: { select: { id: true, name: true } }, creditNotes: OWED.creditNotes,
        },
      },
    },
  });
  if (!schedule) return null;
  const { lines, totals } = scheduleAmounts(schedule.lineItems);
  return {
    ...schedule,
    lastProblem: schedule.lastProblem as ScheduleProblem | null,
    lineItems: schedule.lineItems.map((line, i) => ({ ...line, lineTotal: lines[i].lineTotal.toString() })),
    totals,
  };
}

/** For the link on an invoice: null also if the user may see the invoice but not its schedule. */
export async function getScheduleFrequency(id: string) {
  const user = await requireAuthenticated();
  const schedule = await prismadb.invoice_Schedules.findFirst({
    where: { AND: [{ id, deletedAt: null }, invoiceReadScopeWhere(user)] },
    select: { frequency: true },
  });
  return schedule?.frequency ?? null;
}

/** Whether the dates of the schedule can still change: once it has an invoice they cannot. */
export async function hasScheduledInvoice(scheduleId: string): Promise<boolean> {
  return (await prismadb.invoices.findFirst({ where: { scheduleId }, select: { id: true } })) !== null;
}

/** What the form offers, as on the page for a new invoice. */
export async function getScheduleFormOptions() {
  await requireAuthenticated();
  const [products, taxRates, series, currencies, settings] = await Promise.all([
    prismadb.crm_Products.findMany({
      select: { id: true, name: true, unit_code: true },
      where: { status: "ACTIVE", deletedAt: null },
      orderBy: { name: "asc" },
    }),
    prismadb.invoice_TaxRates.findMany({
      select: { id: true, name: true, rate: true, vatCategory: true, exemptionReason: true, vatexCode: true },
      where: { active: true },
      orderBy: { rate: "desc" },
    }),
    prismadb.invoice_Series.findMany({
      select: { id: true, name: true },
      where: { active: true },
      orderBy: { name: "asc" },
    }),
    prismadb.currency.findMany({
      select: { code: true, name: true },
      where: { isEnabled: true },
      orderBy: { code: "asc" },
    }),
    prismadb.invoice_Settings.findFirst({
      select: { baseCurrency: true, defaultSeriesId: true, defaultTaxRateId: true },
    }),
  ]);
  return {
    products,
    taxRates: taxRates.map((taxRate) => ({ ...taxRate, rate: taxRate.rate.toString() })),
    series,
    currencies,
    settings,
  };
}
