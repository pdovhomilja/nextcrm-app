import { buildInvoiceIsdoc } from "@/lib/invoices/isdoc";
import { buildInvoiceUbl } from "@/lib/invoices/ubl";

export const E_INVOICE_FORMATS = {
  ubl: { build: buildInvoiceUbl, extension: "xml" },
  isdoc: { build: buildInvoiceIsdoc, extension: "isdoc" },
} as const;
export type EInvoiceFormat = keyof typeof E_INVOICE_FORMATS;

/** "2026/001" as "2026-001.xml": numbers may hold characters that file names cannot. */
export const eInvoiceFileName = (number: string, format: EInvoiceFormat) =>
  `${number.replace(new RegExp("[^\\p{L}\\p{N}._-]+", "gu"), "-")}.${E_INVOICE_FORMATS[format].extension}`;
