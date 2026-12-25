// Run by pdf-render.test.ts in its own process: @react-pdf/renderer is ESM and does not load in jest.
// Reads the PDF data from stdin, renders the invoice and prints the text of the PDF and its embedded fonts.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import type { InvoicePdfData } from "../../lib/invoices/pdf/templates/default-invoice";

Object.assign(globalThis, { React }); // the app's JSX transform adds it in Next.js

const { renderInvoicePdf } = createRequire(import.meta.url)("../../lib/invoices/pdf/render.tsx");
const { PDFParse } = await import("pdf-parse");

const data = JSON.parse(readFileSync(0, "utf8")) as InvoicePdfData;
const pdf: Buffer = await renderInvoicePdf(data);
const { text } = await new PDFParse({ data: new Uint8Array(pdf) }).getText();
const fonts = Array.from(new Set(Array.from(pdf.toString("latin1").matchAll(/\/BaseFont \/(?:[A-Z]{6}\+)?([\w-]+)/g), (m) => m[1])));
const images = pdf.toString("latin1").split("/Subtype /Image").length - 1;
console.log(JSON.stringify({ text, fonts, images }));
