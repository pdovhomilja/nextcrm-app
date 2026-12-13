// A spreadsheet program reads text that starts with = + - or @ as a formula. An apostrophe in front keeps it
// text. The import takes that one apostrophe off again, so an exported file gives the same data back; a value
// that already has the apostrophe gets a second one, to tell the two apart.
// A cell can also start after ";" or a line break: programs that split on ";" do not look at our quotes.
const START = /(?<=^|[;\r\n])(?='*[  "]*[=+\-@\t\r＝＋－＠])/g;
const ADDED = /(?<=^|[;\r\n])'(?='*[  "]*[=+\-@\t\r＝＋－＠])/g;
// Only digits and phone punctuation: no cell or function name, so nothing to run. "+420 777 123 456" stays as it is.
const PHONE = /^[+-][\d ().\/-]*$/;

const protectFormula = (value: string): string => (PHONE.test(value) ? value : value.replace(START, "'"));

export const unprotectFormula = (value: string): string => value.replace(ADDED, "");

/** A text value as one cell of a comma-separated file. */
export function csvCell(raw: string): string {
  const value = protectFormula(raw);
  return /[,;"\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
