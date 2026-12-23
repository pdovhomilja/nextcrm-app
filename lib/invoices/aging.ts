import { Decimal } from "decimal.js";
import { startOfUtcDay } from "./overdue";

export const AGING_BUCKETS = ["current", "1to30", "31to60", "61to90", "over90", "undated"] as const;
type AgingBucket = (typeof AGING_BUCKETS)[number];

type AgingRow = {
  currency: string;
  dueDate: Date | null;
  balanceDue: { toString(): string };
};

function agingBucket(dueDate: Date | null, today: number): AgingBucket {
  if (!dueDate) return "undated";
  const daysLate = (today - startOfUtcDay(dueDate).getTime()) / 86_400_000;
  if (daysLate <= 0) return "current";
  if (daysLate <= 30) return "1to30";
  if (daysLate <= 60) return "31to60";
  if (daysLate <= 90) return "61to90";
  return "over90";
}

export function summarizeInvoiceAging(invoices: AgingRow[], now: Date) {
  const today = startOfUtcDay(now).getTime();
  const byCurrency = new Map<string, Map<AgingBucket, Decimal>>();
  for (const invoice of invoices) {
    const balances = byCurrency.get(invoice.currency) ?? new Map<AgingBucket, Decimal>();
    const bucket = agingBucket(invoice.dueDate, today);
    const total = balances.get(bucket) ?? new Decimal(0);
    balances.set(bucket, total.add(invoice.balanceDue.toString()));
    byCurrency.set(invoice.currency, balances);
  }
  return Array.from(byCurrency).sort(([a], [b]) => a.localeCompare(b)).map(([currency, balances]) => ({
    currency,
    balances: AGING_BUCKETS.map(bucket => balances.get(bucket)?.toFixed(2) ?? null),
  }));
}
