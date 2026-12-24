import { Decimal } from "decimal.js";
import { prismadb } from "@/lib/prisma";

type Tx = Parameters<Parameters<typeof prismadb.$transaction>[0]>[0];

/** Two changes to the payments of an invoice are saved one after the other. Call it before reading the invoice. */
export async function lockInvoice(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Invoices" WHERE id = ${id}::uuid FOR UPDATE`;
}

/** What the recorded payments come to. Lock the invoice first, or another payment may be missing. */
export async function sumPayments(tx: Tx, invoiceId: string): Promise<Decimal> {
  const { _sum } = await tx.invoice_Payments.aggregate({ where: { invoiceId }, _sum: { amount: true } });
  return new Decimal(_sum.amount?.toString() ?? 0);
}
