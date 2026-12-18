"use server";

import { prismadb } from "@/lib/prisma";
import { getUser } from "@/actions/get-user";
import { mapLegacyRole } from "@/lib/authz";
import { canPauseReminders, type InvoiceStatus } from "@/lib/invoices/permissions";

/** Stops or resumes the payment reminders of one invoice, for example while the customer disputes it. */
export async function setRemindersPaused(invoiceId: string, paused: boolean) {
  const user = await getUser();

  const invoice = await prismadb.invoices.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { status: true, createdBy: true, remindersPaused: true },
  });

  if (
    !canPauseReminders(
      { status: invoice.status as InvoiceStatus, createdBy: invoice.createdBy },
      { id: user.id, role: mapLegacyRole(user.role) }
    )
  ) {
    throw new Error("Cannot change the reminders of this invoice");
  }
  if (invoice.remindersPaused === paused) return;

  await prismadb.invoices.update({
    where: { id: invoiceId },
    data: {
      remindersPaused: paused,
      activity: {
        create: { actorId: user.id, action: paused ? "REMINDERS_PAUSED" : "REMINDERS_RESUMED" },
      },
    },
  });
}
