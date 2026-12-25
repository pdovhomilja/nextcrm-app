"use server";

import type { z } from "zod";
import { prismadb } from "@/lib/prisma";
import {
  requireAuthenticated,
  assertCanWriteAccount,
  AuthenticationError,
  AuthorizationError,
  type AuthzUser,
} from "@/lib/authz";
import { einvoiceFields } from "@/lib/invoices/einvoice";
import { canEditInvoice, invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { addDays, afterMissedDates, appToday, nextScheduleDate } from "@/lib/invoices/schedule-dates";
import { lockSchedule, ownerCanInvoice } from "@/lib/invoices/schedules";
import { createInvoiceScheduleSchema, updateInvoiceScheduleSchema } from "@/types/invoice";

type Tx = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

/** The messages of createInvoice, which has the same rules. */
function denied(e: unknown): never {
  if (e instanceof AuthenticationError) throw new Error("Unauthorized");
  if (e instanceof AuthorizationError) throw new Error("Forbidden");
  throw e;
}

/** Locks the schedule and reads it, if the user could edit a draft of it. */
async function lockForChange(tx: Tx, id: string, user: AuthzUser) {
  await lockSchedule(tx, id);
  const schedule = await tx.invoice_Schedules.findFirst({
    where: { AND: [{ id, deletedAt: null }, invoiceReadScopeWhere(user)] },
    include: { createdByUser: { select: { id: true, role: true, userStatus: true } } },
  });
  if (!schedule || !canEditInvoice({ status: "DRAFT", createdBy: schedule.createdBy }, user)) {
    throw new AuthorizationError();
  }
  return schedule;
}

function lineItemData(lineItems: z.infer<typeof updateInvoiceScheduleSchema>["lineItems"]) {
  return lineItems.map((line) => ({
    position: line.position,
    productId: line.productId ?? null,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountPercent: line.discountPercent,
    taxRateId: line.taxRateId ?? null,
    ...einvoiceFields(line),
  }));
}

/** A start date in the past only sets the rhythm: the first invoice is for the first date from today on. */
export async function createInvoiceSchedule(raw: unknown) {
  const user = await requireAuthenticated().catch(denied);
  const { lineItems, ...input } = createInvoiceScheduleSchema.parse(raw);
  await assertCanWriteAccount(user, input.accountId).catch(denied);

  const nextRunDate = nextScheduleDate(input, appToday(new Date()));
  if (!nextRunDate) return { error: "NO_DATES" as const };

  return prismadb.invoice_Schedules.create({
    data: { ...input, createdBy: user.id, nextRunDate, lineItems: { create: lineItemData(lineItems) } },
    select: { id: true },
  });
}

/** Invoices already created stay as they are; the changes count from the next one. */
export async function updateInvoiceSchedule(id: string, raw: unknown) {
  const user = await requireAuthenticated().catch(denied);
  const { lineItems, skipMissed, formDay, ...input } = updateInvoiceScheduleSchema.parse(raw);
  const today = appToday(new Date());

  return prismadb.$transaction(async (tx) => {
    const schedule = await lockForChange(tx, id, user);
    await assertCanWriteAccount(user, schedule.accountId, undefined, tx);

    const last = await tx.invoices.findFirst({
      where: { scheduleId: id },
      orderBy: { scheduledFor: "desc" },
      select: { scheduledFor: true },
    });
    const newRhythm =
      input.frequency !== schedule.frequency || input.startDate.getTime() !== schedule.startDate.getTime();
    // With other dates, a period that has its invoice could get a second one
    if (newRhythm && last) return { error: "DATES_FIXED" as const };

    // The next date stays, also one that is still waiting for its invoice, unless the user skips the missed dates.
    // An ended schedule goes on from today
    let from = today;
    if (!newRhythm && schedule.nextRunDate) {
      // A date that came while the form was open was not among the missed ones it showed, so it is not skipped.
      // A day after today would skip dates that are not missed
      const skipUntil = formDay && formDay < today ? formDay : today;
      from = skipMissed ? afterMissedDates(schedule.nextRunDate, skipUntil) : schedule.nextRunDate;
    } else if (last?.scheduledFor && last.scheduledFor >= today) {
      from = addDays(last.scheduledFor, 1);
    }

    await tx.invoice_Schedules.update({
      where: { id },
      data: {
        ...input,
        nextRunDate: nextScheduleDate(input, from),
        lastProblem: null,
        // Otherwise nothing but a new schedule would help once the owner has left
        ...(!(await ownerCanInvoice(tx, schedule)) && { createdBy: user.id }),
        lineItems: { deleteMany: {}, create: lineItemData(lineItems) },
      },
    });
    return { id };
  }).catch(denied);
}

/** Dates that pass during the pause get no invoice: resuming goes on with the first date from today on. */
export async function setInvoiceSchedulePaused(id: string, paused: boolean) {
  const user = await requireAuthenticated().catch(denied);
  const today = appToday(new Date());

  await prismadb.$transaction(async (tx) => {
    const schedule = await lockForChange(tx, id, user);
    if (schedule.paused === paused) return;
    const next = schedule.nextRunDate;
    await tx.invoice_Schedules.update({
      where: { id },
      data: paused
        ? { paused: true }
        : { paused: false, lastProblem: null, nextRunDate: next && nextScheduleDate(schedule, afterMissedDates(next, today)) },
    });
  }).catch(denied);
}

/** Its invoices stay, drafts included. */
export async function deleteInvoiceSchedule(id: string) {
  const user = await requireAuthenticated().catch(denied);

  await prismadb.$transaction(async (tx) => {
    await lockForChange(tx, id, user);
    await tx.invoice_Schedules.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        deletedBy: user.id,
        // Or an admin could never delete the tax rates again
        lineItems: { updateMany: { where: {}, data: { taxRateId: null } } },
      },
    });
  }).catch(denied);
}
