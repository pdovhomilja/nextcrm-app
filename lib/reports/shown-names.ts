type Named = { name: string };

// The report queries name their rows in English ("2026-01", "Unassigned"), and the exports, the scheduled mails and
// MCP use those names. The report pages replace them only for the screen.

/** The rows with the month ("2026-01") written in the user's language. */
export const withMonthNames = <T extends Named>(data: T[], locale: string): T[] =>
  data.map((row) => ({
    ...row,
    name: new Date(`${row.name}-01`).toLocaleDateString(locale, { month: "short", year: "numeric", timeZone: "UTC" }),
  }));

/** The rows with each name found in `names` replaced by its label. Stored names stay as they are. */
export const withNames = <T extends Named>(data: T[], names: Record<string, string>): T[] =>
  data.map((row) => ({ ...row, name: Object.hasOwn(names, row.name) ? names[row.name] : row.name }));
