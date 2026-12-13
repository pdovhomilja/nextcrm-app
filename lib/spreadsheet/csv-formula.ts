// A spreadsheet program runs a CSV cell that starts with = + - @, tab or CR as a formula. An apostrophe in
// front makes it text. The import takes that one apostrophe off again, so an exported file gives the same
// data back; a value that already has the apostrophe gets a second one, to tell the two apart.
const FORMULA = /^'*[=+\-@\t\r]/;
// Only digits and phone punctuation: no cell or function name, so nothing to run. "+420 777 123 456" stays as it is.
const PHONE = /^[+-][\d ().\/-]*$/;

export const protectFormula = (value: string): string =>
  FORMULA.test(value) && !PHONE.test(value) ? `'${value}` : value;

export const unprotectFormula = (value: string): string =>
  value.startsWith("'") && FORMULA.test(value) ? value.slice(1) : value;
