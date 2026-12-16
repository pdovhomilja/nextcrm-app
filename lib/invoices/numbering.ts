import type { DbClient } from "@/lib/prisma";

export function formatNumber(template: string, year: number, counter: number): string {
  return template
    .replace(/\{YYYY\}/g, String(year))
    .replace(/\{(#+)\}/g, (_, hashes: string) =>
      String(counter).padStart(hashes.length, "0"),
    );
}

/** Also the keys of the messages in InvoicesAdminPage.series. */
export const SERIES_TEMPLATE_ERRORS = ["templateNoNumber", "templateNoYear", "templateNoMonth"] as const;
export type SeriesTemplateError = (typeof SERIES_TEMPLATE_ERRORS)[number];

/** Why a series with this template would give the same number twice, or null. */
export function seriesTemplateError(template: string, resetPolicy: string): SeriesTemplateError | null {
  if (!/\{#+\}/.test(template)) return "templateNoNumber";
  if (resetPolicy === "YEARLY" && !template.includes("{YYYY}")) return "templateNoYear";
  if (resetPolicy === "MONTHLY" && !(template.includes("{YYYY}") && template.includes("{MM}"))) return "templateNoMonth";
  return null;
}

type TxClient = Pick<DbClient, "invoice_Series" | "invoices">;

/**
 * The first counter from `counter` on whose number no invoice has, in any series. Numbers can be taken when the
 * template or reset policy was changed back, another series has the same template, or the clock went back.
 */
async function firstFreeCounter(tx: TxClient, counter: number, numberFor: (counter: number) => string): Promise<number> {
  // Normally the first number is free; after that look at 1000 at a time
  for (let size = 1; ; size = 1000) {
    const numbers = Array.from({ length: size }, (_, i) => numberFor(counter + i));
    const taken = await tx.invoices.findMany({ where: { number: { in: numbers } }, select: { number: true } });
    const takenNumbers = new Set(taken.map((invoice) => invoice.number));
    const free = numbers.findIndex((number) => !takenNumbers.has(number));
    if (free !== -1) return counter + free;
    counter += size;
  }
}

/** The highest running number an invoice already has with this template in the month and year of `date` (UTC), or 0. */
export async function highestUsedCounter(tx: TxClient, template: string, date: Date): Promise<number> {
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const [before, after] = template
    .replace(/\{MM\}/g, month)
    .split(/\{#+\}/)
    .map((part) => formatNumber(part, date.getUTCFullYear(), 0));
  const used = await tx.invoices.findMany({ where: { number: { startsWith: before, endsWith: after } }, select: { number: true } });
  const counters = used
    .map(({ number }) => (number ?? "").slice(before.length, (number ?? "").length - after.length))
    .filter((counter) => /^\d+$/.test(counter));
  return Math.max(0, ...counters.map(Number));
}

/**
 * The next number of the series; call it in a Serializable transaction. The UTC date decides the month and year.
 * A series saved before templates were checked keeps working: without a running number it gets one at the end,
 * and it does not restart when its numbers would repeat.
 */
export async function consumeNextNumber(
  tx: TxClient,
  seriesId: string,
  now?: Date,
): Promise<{ number: string; seriesId: string }> {
  const series = await tx.invoice_Series.findUniqueOrThrow({ where: { id: seriesId } });
  // Read the clock after the series: an invoice issued in between may have started the new month already
  const date = now ?? new Date();
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const template = /\{#+\}/.test(series.prefixTemplate) ? series.prefixTemplate : `${series.prefixTemplate}{#}`;
  const newYear = series.currentYear !== year;
  const newMonth = newYear || (series.currentMonth !== null && series.currentMonth !== month);
  const restart =
    seriesTemplateError(template, series.resetPolicy) === null &&
    ((series.resetPolicy === "YEARLY" && newYear) || (series.resetPolicy === "MONTHLY" && newMonth));
  const numberFor = (n: number) => formatNumber(template.replace(/\{MM\}/g, String(month).padStart(2, "0")), year, n);
  const counter = await firstFreeCounter(tx, restart ? 1 : series.counter + 1, numberFor);
  await tx.invoice_Series.update({
    where: { id: seriesId },
    data: { counter, currentYear: year, currentMonth: month },
  });
  return { number: numberFor(counter), seriesId };
}
