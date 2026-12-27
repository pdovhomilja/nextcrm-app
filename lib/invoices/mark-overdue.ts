import { prismadb } from "@/lib/prisma";
import { OPEN_STATUSES, overdueWhere } from "@/lib/invoices/overdue";
import { coveredInvoices } from "@/lib/invoices/payments";

/**
 * Marks unpaid invoices whose due date has passed as OVERDUE and records it in their activity, without an actor.
 * Which invoices count is in `overdueWhere`; the invoice list highlights the same ones.
 *
 * The conditions are in the UPDATE itself: a payment or a second run that gets there first wins, and the row is
 * left alone. One UPDATE per status, because the activity records which status the invoice had.
 */
export async function markOverdueInvoices(now: Date): Promise<number> {
  let marked = 0;
  for (const from of OPEN_STATUSES) {
    marked += await prismadb.$transaction(
      async (tx) => {
        const where = overdueWhere(from, now);
        const invoices = await tx.invoices.updateManyAndReturn({
          where: { ...where, id: { notIn: await coveredInvoices(tx, where) } },
          data: { status: "OVERDUE" },
          select: { id: true },
        });
        await tx.invoice_Activity.createMany({
          data: invoices.map(({ id }) => ({
            invoiceId: id,
            action: "STATUS_CHANGED",
            meta: { from, to: "OVERDUE" },
          })),
        });
        return invoices.length;
      },
      { timeout: 60_000 }, // the first run marks every old invoice at once
    );
  }
  return marked;
}
