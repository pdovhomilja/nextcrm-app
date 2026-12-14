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

type TxClient = Pick<DbClient, "invoice_Series">;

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
  const counter = restart ? 1 : series.counter + 1;
  await tx.invoice_Series.update({
    where: { id: seriesId },
    data: { counter, currentYear: year, currentMonth: month },
  });
  const number = formatNumber(template.replace(/\{MM\}/g, String(month).padStart(2, "0")), year, counter);
  return { number, seriesId };
}
