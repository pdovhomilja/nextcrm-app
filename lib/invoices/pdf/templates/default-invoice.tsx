import {
  Document,
  Image as PdfImage,
  Page,
  Text,
  View,
  StyleSheet,
} from "@react-pdf/renderer";
import { PDF_FONTS } from "../fonts";
import { formatPdfDate, formatPdfMoney, formatPdfNumber } from "../format";
import { getPdfStrings, type PdfStrings } from "../i18n";

/* ------------------------------------------------------------------ */
/*  Data interfaces                                                    */
/* ------------------------------------------------------------------ */

export interface PdfParty {
  name: string;
  street?: string;
  city?: string;
  zip?: string;
  country?: string;
  vatId?: string;
  regId?: string;
}

export interface PdfLineItem {
  position: number;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  lineTotal: string;
}

export interface PdfVatBucket {
  rate: string;
  base: string;
  vat: string;
}

export interface PdfPaymentInfo {
  bankName?: string;
  iban?: string;
  swift?: string;
  variableSymbol?: string;
}

export interface InvoicePdfData {
  type: "INVOICE" | "CREDIT_NOTE" | "PROFORMA";
  number: string;
  /** On a credit note: the invoice it corrects */
  originalInvoiceNumber?: string;
  issueDate: string;
  dueDate?: string;
  taxableSupplyDate?: string;
  locale: string;
  currency: string;

  /** Data URL of a PNG */
  logo?: string;
  supplier: PdfParty;
  customer: PdfParty;

  lineItems: PdfLineItem[];

  subtotal: string;
  vatTotal: string;
  grandTotal: string;
  vatBreakdown: PdfVatBucket[];

  payment?: PdfPaymentInfo;
  publicNotes?: string;
  footerText?: string;
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 9, fontFamily: PDF_FONTS },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  logo: { maxWidth: 200, maxHeight: 60, alignSelf: "flex-start", marginBottom: 10 },
  title: { fontSize: 18, fontWeight: 700 },
  metaLabel: { fontSize: 8, color: "#666" },
  metaValue: { fontSize: 10, fontWeight: 700 },
  section: { marginBottom: 12 },
  parties: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  partyBox: { width: "48%" },
  partyTitle: { fontSize: 10, fontWeight: 700, marginBottom: 4 },
  partyLine: { fontSize: 9, marginBottom: 1 },
  rtl: { direction: "rtl", textAlign: "left" },
  table: { marginBottom: 12 },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#333",
    paddingBottom: 4,
    marginBottom: 4,
    fontWeight: 700,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 2,
    borderBottomWidth: 0.5,
    borderBottomColor: "#ddd",
  },
  colPos: { width: "5%" },
  colDesc: { width: "28%" },
  colQty: { width: "10%", textAlign: "right" },
  colPrice: { width: "17%", textAlign: "right" },
  colDisc: { width: "10%", textAlign: "right" },
  colVat: { width: "10%", textAlign: "right" },
  colTotal: { width: "20%", textAlign: "right" },
  totalsBox: { alignSelf: "flex-end", width: "40%", marginTop: 8 },
  totalsRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  totalsLabel: { fontSize: 9 },
  totalsValue: { fontSize: 9, fontWeight: 700, textAlign: "right" },
  grandRow: {
    flexDirection: "row",
    flexWrap: "wrap", // an amount in the billions goes under the label, not over it
    justifyContent: "space-between",
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: "#333",
    marginTop: 2,
  },
  grandLabel: { fontSize: 11, fontWeight: 700 },
  grandValue: { fontSize: 11, fontWeight: 700, textAlign: "right", marginLeft: "auto" },
  paymentBox: { marginTop: 16, padding: 8, backgroundColor: "#f5f5f5" },
  paymentTitle: { fontSize: 10, fontWeight: 700, marginBottom: 4 },
  paymentLine: { fontSize: 9, marginBottom: 1 },
  notes: { marginTop: 12, fontSize: 8, color: "#555" },
  footerText: { marginTop: "auto", paddingTop: 16, fontSize: 7, color: "#555" },
  footer: { position: "absolute", bottom: 20, left: 40, right: 40, fontSize: 7, color: "#999", textAlign: "center" },
});

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function typeTitle(type: InvoicePdfData["type"], t: PdfStrings): string {
  switch (type) {
    case "CREDIT_NOTE": return t.creditNote;
    case "PROFORMA": return t.proforma;
    default: return t.invoice;
  }
}

const STARTS_IN_ARABIC = new RegExp("^\\P{L}*\\p{Script=Arabic}", "u");

/** A text that starts with an Arabic letter reads from the right, as `dir="auto"` does on a page. */
function textDirection(text: string) {
  return STARTS_IN_ARABIC.test(text) ? s.rtl : {};
}

function PartyBlock({ party, label, t }: { party: PdfParty; label: string; t: PdfStrings }) {
  const town = [party.zip, party.city].filter(Boolean).join(" ");
  return (
    <View style={s.partyBox}>
      <Text style={s.partyTitle}>{label}</Text>
      <Text style={[s.partyLine, textDirection(party.name)]}>{party.name}</Text>
      {party.street && <Text style={[s.partyLine, textDirection(party.street)]}>{party.street}</Text>}
      {town && <Text style={[s.partyLine, textDirection(town)]}>{town}</Text>}
      {party.country && <Text style={[s.partyLine, textDirection(party.country)]}>{party.country}</Text>}
      {party.regId && <Text style={s.partyLine}>{t.regId}: {party.regId}</Text>}
      {party.vatId && <Text style={s.partyLine}>{t.vatId}: {party.vatId}</Text>}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/*  Document                                                           */
/* ------------------------------------------------------------------ */

export function InvoicePdf({ data }: { data: InvoicePdfData }) {
  const t = getPdfStrings(data.locale);
  const date = (value: string) => formatPdfDate(value, data.locale);
  const number = (value: string) => formatPdfNumber(value, data.locale);
  const money = (value: string) => formatPdfMoney(value, data.locale);
  const total = (value: string) => `${money(value)}\u00a0${data.currency}`;

  return (
    <Document>
      <Page size="A4" style={s.page}>
        {/* Header */}
        <View style={s.header}>
          <View>
            {data.logo && <PdfImage src={data.logo} style={s.logo} />}
            <Text style={s.title}>{typeTitle(data.type, t)}</Text>
            <Text style={s.metaValue}>{data.number}</Text>
            {data.originalInvoiceNumber && (
              <>
                <Text style={s.metaLabel}>{t.originalInvoice}</Text>
                <Text style={s.metaValue}>{data.originalInvoiceNumber}</Text>
              </>
            )}
          </View>
          <View>
            <Text style={s.metaLabel}>{t.issueDate}</Text>
            <Text style={s.metaValue}>{date(data.issueDate)}</Text>
            {data.dueDate && (
              <>
                <Text style={s.metaLabel}>{t.dueDate}</Text>
                <Text style={s.metaValue}>{date(data.dueDate)}</Text>
              </>
            )}
            {data.taxableSupplyDate && (
              <>
                <Text style={s.metaLabel}>{t.taxableSupplyDate}</Text>
                <Text style={s.metaValue}>{date(data.taxableSupplyDate)}</Text>
              </>
            )}
          </View>
        </View>

        {/* Parties */}
        <View style={s.parties}>
          <PartyBlock party={data.supplier} label={t.supplier} t={t} />
          <PartyBlock party={data.customer} label={t.customer} t={t} />
        </View>

        {/* Line items table */}
        <View style={s.table}>
          <View style={s.tableHeader}>
            <Text style={s.colPos}>#</Text>
            <Text style={s.colDesc}>{t.description}</Text>
            <Text style={s.colQty}>{t.qty}</Text>
            <Text style={s.colPrice}>{t.unitPrice}</Text>
            <Text style={s.colDisc}>{t.discount}</Text>
            <Text style={s.colVat}>{t.vat}</Text>
            <Text style={s.colTotal}>{t.lineTotal}</Text>
          </View>
          {data.lineItems.map((li, i) => (
            <View style={s.tableRow} key={li.position}>
              <Text style={s.colPos}>{i + 1}</Text>
              <Text style={[s.colDesc, textDirection(li.description)]}>{li.description}</Text>
              <Text style={s.colQty}>{number(li.quantity)}</Text>
              <Text style={s.colPrice}>{money(li.unitPrice)}</Text>
              <Text style={s.colDisc}>{number(li.discountPercent)}%</Text>
              <Text style={s.colVat}>{number(li.taxRate)}%</Text>
              <Text style={s.colTotal}>{total(li.lineTotal)}</Text>
            </View>
          ))}
        </View>

        {/* Totals */}
        <View style={s.totalsBox}>
          <View style={s.totalsRow}>
            <Text style={s.totalsLabel}>{t.subtotal}</Text>
            <Text style={s.totalsValue}>{total(data.subtotal)}</Text>
          </View>
          {data.vatBreakdown.map((vb) => (
            <View style={s.totalsRow} key={vb.rate}>
              <Text style={s.totalsLabel}>{t.vat} {number(vb.rate)}%</Text>
              <Text style={s.totalsValue}>{total(vb.vat)}</Text>
            </View>
          ))}
          <View style={s.totalsRow}>
            <Text style={s.totalsLabel}>{t.vatTotal}</Text>
            <Text style={s.totalsValue}>{total(data.vatTotal)}</Text>
          </View>
          <View style={s.grandRow}>
            <Text style={s.grandLabel}>{t.grandTotal}</Text>
            <Text style={s.grandValue}>{total(data.grandTotal)}</Text>
          </View>
        </View>

        {/* Payment info */}
        {data.payment && (
          <View style={s.paymentBox}>
            <Text style={s.paymentTitle}>{t.paymentInstructions}</Text>
            {data.payment.bankName && (
              <Text style={s.paymentLine}>{t.bank}: {data.payment.bankName}</Text>
            )}
            {data.payment.iban && (
              <Text style={s.paymentLine}>{t.iban}: {data.payment.iban}</Text>
            )}
            {data.payment.swift && (
              <Text style={s.paymentLine}>{t.swift}: {data.payment.swift}</Text>
            )}
            {data.payment.variableSymbol && (
              <Text style={s.paymentLine}>{t.variableSymbol}: {data.payment.variableSymbol}</Text>
            )}
          </View>
        )}

        {/* Notes */}
        {data.publicNotes && (
          <Text style={[s.notes, textDirection(data.publicNotes)]}>{data.publicNotes}</Text>
        )}

        {/* The footer text of the settings: at the bottom of the last page, and in the flow, so that it covers nothing */}
        {data.footerText && (
          <Text style={[s.footerText, textDirection(data.footerText)]}>{data.footerText}</Text>
        )}

        {/* Footer with page numbers */}
        <Text
          style={s.footer}
          render={({ pageNumber, totalPages }) =>
            `${t.page} ${pageNumber} ${t.of} ${totalPages}`
          }
          fixed
        />
      </Page>
    </Document>
  );
}
