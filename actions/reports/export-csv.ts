import { csvCell } from "@/lib/spreadsheet/csv-formula";
import type { ChartDataPoint } from "./types";

export function generateCSV(data: ChartDataPoint[], headers: string[]): string {
  const headerRow = headers.join(",");
  if (data.length === 0) return headerRow;
  const rows = data.map((row) => [csvCell(row.name), String(row.Number)].join(","));
  return [headerRow, ...rows].join("\n");
}
