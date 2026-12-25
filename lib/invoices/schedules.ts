import type { Prisma } from "@prisma/client";
import { Decimal } from "decimal.js";
import { assertCanWriteAccount, AuthorizationError, mapLegacyRole } from "@/lib/authz";
import { einvoiceFields } from "@/lib/invoices/einvoice";
import { computeInvoiceTotals, computeLineTotal } from "@/lib/invoices/totals";
import { addDays, appToday, nextScheduleDate } from "@/lib/invoices/schedule-dates";
import { prismadb } from "@/lib/prisma";

/** Why a schedule created no invoice. Also the keys of the messages in InvoicesPage.recurring.problems. */
export const SCHEDULE_PROBLEMS = [
  "ACCOUNT_ARCHIVED", "OWNER_NO_ACCESS", "TAX_RATE_INACTIVE", "SERIES_INACTIVE", "CURRENCY_DISABLED", "FAILED",
] as const;
export type ScheduleProblem = (typeof SCHEDULE_PROBLEMS)[number];

type Tx = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

const TEMPLATE = {
  account: { select: { deletedAt: true } },
  createdByUser: { select: { id: true, role: true, userStatus: true } },
  series: { select: { active: true } },
  currencyRef: { select: { isEnabled: true } },
  lineItems: { include: { taxRate: true }, orderBy: { position: "asc" } },
} satisfies Prisma.Invoice_SchedulesInclude;

type Schedule = Prisma.Invoice_SchedulesGetPayload<{ include: typeof TEMPLATE }>;

/** Two runs of the job, or the job and an edit, take the same schedule one after the other. */
export async function lockSchedule(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Invoice_Schedules" WHERE id = ${id}::uuid FOR UPDATE`;
}

/** What the lines of a schedule come to with the tax rates of today. */
export function scheduleAmounts(lineItems: Pick<Schedule["lineItems"][number], "quantity" | "unitPrice" | "discountPercent" | "taxRate">[]) {
  const lines = lineItems.map((line) => ({
    quantity: new Decimal(line.quantity.toString()),
    unitPrice: new Decimal(line.unitPrice.toString()),
    discountPercent: new Decimal(line.discountPercent.toString()),
    taxRate: new Decimal(line.taxRate?.rate.toString() ?? 0),
  }));
  return { lines: lines.map(computeLineTotal), totals: computeInvoiceTotals(lines) };
}

/** Whether the owner could still create an invoice for this account by hand: the job must not do more. */
export async function ownerCanInvoice(
  tx: Tx,
  { createdByUser: owner, accountId }: Pick<Schedule, "createdByUser" | "accountId">,
): Promise<boolean> {
  if (owner.userStatus !== "ACTIVE") return false;
  try {
    await assertCanWriteAccount({ id: owner.id, role: mapLegacyRole(owner.role) }, accountId, undefined, tx);
    return true;
  } catch (e) {
    if (e instanceof AuthorizationError) return false;
    throw e;
  }
}

async function findProblem(tx: Tx, schedule: Schedule): Promise<ScheduleProblem | null> {
  if (schedule.account.deletedAt) return "ACCOUNT_ARCHIVED";
  if (!(await ownerCanInvoice(tx, schedule))) return "OWNER_NO_ACCESS";
  if (schedule.lineItems.some((line) => line.taxRate && !line.taxRate.active)) return "TAX_RATE_INACTIVE";
  if (schedule.series && !schedule.series.active) return "SERIES_INACTIVE";
  if (!schedule.currencyRef.isEnabled) return "CURRENCY_DISABLED";
  return null;
}

type BankDetails = Pick<Prisma.InvoicesUncheckedCreateInput, "bankName" | "iban" | "swift">;

/**
 * Creates the draft for the next date of the schedule if that date has come, and moves the schedule on, in one
 * transaction. The draft has no due date: issuing counts it from the issue date.
 */
async function createNextDraft(id: string, today: Date, bank: BankDetails | null): Promise<boolean> {
  return prismadb.$transaction(async (tx) => {
    await lockSchedule(tx, id);
    const schedule = await tx.invoice_Schedules.findFirst({
      where: { id, deletedAt: null, paused: false, nextRunDate: { lte: today } },
      include: TEMPLATE,
    });
    if (!schedule) return false;

    const problem = await findProblem(tx, schedule);
    if (problem) {
      await tx.invoice_Schedules.update({
        where: { id },
        // An archived customer gets nothing. Paused, so that restoring the account later creates no pile of drafts
        data: { lastProblem: problem, ...(problem === "ACCOUNT_ARCHIVED" && { paused: true }) },
      });
      return false;
    }

    const scheduledFor = schedule.nextRunDate!;
    const { lines, totals } = scheduleAmounts(schedule.lineItems);
    await tx.invoices.create({
      data: {
        type: "INVOICE",
        status: "DRAFT",
        scheduleId: id,
        scheduledFor,
        createdBy: schedule.createdBy,
        accountId: schedule.accountId,
        seriesId: schedule.seriesId,
        currency: schedule.currency,
        publicNotes: schedule.publicNotes,
        internalNotes: schedule.internalNotes,
        ...bank,
        subtotal: totals.subtotal.toString(),
        discountTotal: totals.discountTotal.toString(),
        vatTotal: totals.vatTotal.toString(),
        grandTotal: totals.grandTotal.toString(),
        balanceDue: totals.grandTotal.toString(),
        lineItems: {
          create: schedule.lineItems.map((line, i) => ({
            position: line.position,
            productId: line.productId,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            taxRateId: line.taxRateId,
            ...einvoiceFields(line),
            lineSubtotal: lines[i].lineSubtotal.toString(),
            lineVat: lines[i].lineVat.toString(),
            lineTotal: lines[i].lineTotal.toString(),
          })),
        },
        activity: {
          create: {
            action: "CREATED_BY_SCHEDULE",
            meta: { scheduleId: id, scheduledFor: scheduledFor.toISOString().slice(0, 10) },
          },
        },
      },
    });
    await tx.invoice_Schedules.update({
      where: { id },
      data: { nextRunDate: nextScheduleDate(schedule, addDays(scheduledFor, 1)), lastProblem: null },
    });
    return true;
  });
}

export async function findDueSchedules(now: Date): Promise<string[]> {
  const due = await prismadb.invoice_Schedules.findMany({
    where: { deletedAt: null, paused: false, nextRunDate: { lte: appToday(now) } },
    select: { id: true },
    orderBy: { nextRunDate: "asc" },
  });
  return due.map(({ id }) => id);
}

/**
 * Creates the drafts that are due at `now`, one per date, also for dates on which the job did not run. An error ends
 * only the schedule it happens in; the next run tries that one again.
 */
export async function runSchedules(ids: string[], now: Date): Promise<{ created: number; failed: string[] }> {
  // What the form for a new invoice fills in too
  const bank = await prismadb.invoice_Settings.findFirst({ select: { bankName: true, iban: true, swift: true } });
  let created = 0;
  const failed: string[] = [];
  for (const id of ids) {
    try {
      while (await createNextDraft(id, appToday(now), bank)) created++;
    } catch (err) {
      console.error(`[INVOICE_SCHEDULE] schedule ${id} failed:`, err);
      failed.push(id);
      await prismadb.invoice_Schedules.updateMany({
        where: { id },
        data: { lastProblem: "FAILED" satisfies ScheduleProblem },
      });
    }
  }
  return { created, failed };
}
