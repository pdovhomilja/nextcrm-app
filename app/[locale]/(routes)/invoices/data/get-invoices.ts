import type { Prisma } from "@prisma/client";
import { prismadb } from "@/lib/prisma";
import { requireAuthenticated } from "@/lib/authz";
import { invoiceReadScopeWhere } from "@/lib/invoices/permissions";
import { summarizeInvoiceAging } from "@/lib/invoices/aging";
import { OWED } from "@/lib/invoices/owed";
import { coveredInvoices } from "@/lib/invoices/payments";
import { OPEN_STATUSES, OVERDUE_TYPE } from "@/lib/invoices/overdue";

export async function getInvoices() {
  const user = await requireAuthenticated();
  return prismadb.invoices.findMany({
    where: invoiceReadScopeWhere(user),
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      account: { select: { id: true, name: true } },
      series: { select: { id: true, name: true } },
      creditNotes: OWED.creditNotes,
    },
  });
}

export async function getInvoiceById(id: string) {
  const user = await requireAuthenticated();
  return prismadb.invoices.findFirst({
    where: { id, ...invoiceReadScopeWhere(user) },
    include: {
      lineItems: {
        include: { product: true, taxRate: true },
        orderBy: { position: "asc" },
      },
      payments: { where: { deletedAt: null }, orderBy: { paidAt: "desc" } },
      activity: {
        include: { actor: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      },
      attachments: true,
      account: true,
      series: true,
      creditNotes: OWED.creditNotes,
      originalInvoice: { select: { id: true, type: true, number: true, status: true, createdBy: true } },
    },
  });
}

/** Whether the admin has set up payment reminders. */
export async function areRemindersOn(): Promise<boolean> {
  const settings = await prismadb.invoice_Settings.findFirst({ select: { reminderDays: true } });
  return (settings?.reminderDays.length ?? 0) > 0;
}


export async function getInvoiceAging(now: Date) {
  const user = await requireAuthenticated();
  const where = {
    AND: [
      invoiceReadScopeWhere(user),
      {
        type: OVERDUE_TYPE,
        status: { in: [...OPEN_STATUSES, "OVERDUE"] },
        balanceDue: { gt: 0 },
      },
    ],
  } satisfies Prisma.InvoicesWhereInput;
  const invoices = await prismadb.invoices.groupBy({
    by: ["currency", "dueDate"],
    where: { ...where, id: { notIn: await coveredInvoices(prismadb, where) } },
    _sum: { balanceDue: true },
  });
  return summarizeInvoiceAging(invoices.map(({ currency, dueDate, _sum }) => ({
    currency,
    dueDate,
    balanceDue: _sum.balanceDue ?? "0",
  })), now);
}
