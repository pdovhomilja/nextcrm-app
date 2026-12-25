import { Body, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import { formatPdfDate, formatPdfMoney } from "@/lib/invoices/pdf/format";
import type { PdfLanguage } from "@/lib/invoices/pdf/i18n";

interface InvoiceReminderEmailProps {
  number: string;
  /** What is still to pay, not the invoice total */
  balance: string;
  /** The numbers of the credit notes taken off the balance */
  creditNotes: string[];
  currency: string;
  /** YYYY-MM-DD */
  dueDate: string;
  companyName: string | null;
  /** The language of the attached PDF */
  language: PdfLanguage;
}

export const reminderSubject = ({ number, language }: Pick<InvoiceReminderEmailProps, "number" | "language">) =>
  language === "cz" ? `Upomínka: faktura ${number}` : `Payment reminder: invoice ${number}`;

export function InvoiceReminderEmail(props: InvoiceReminderEmailProps) {
  const { number, companyName, language } = props;
  const amount = `${formatPdfMoney(props.balance, language)} ${props.currency}`;
  const dueDate = formatPdfDate(props.dueDate, language);
  const creditNotes = props.creditNotes.join(", ");
  const several = props.creditNotes.length > 1;
  const paragraphs =
    language === "cz"
      ? [
          "Dobrý den,",
          `podle naší evidence není faktura ${number} se splatností ${dueDate} plně uhrazena. Zbývá uhradit ${amount}.`,
          creditNotes &&
            `Částka je už snížena o ${several ? "dobropisy" : "dobropis"} ${creditNotes}; přiložená faktura uvádí původní celkovou částku.`,
          "Fakturu s platebními údaji najdete v příloze. Pokud jste ji už zaplatili, považujte prosím tuto zprávu za bezpředmětnou.",
        ]
      : [
          "Hello,",
          `According to our records, invoice ${number}, due on ${dueDate}, has not been paid in full. The remaining balance is ${amount}.`,
          creditNotes &&
            `This amount is already reduced by credit ${several ? "notes" : "note"} ${creditNotes}; the attached invoice shows the original total.`,
          "The invoice with the payment details is attached. If you have already paid it, please disregard this message.",
        ];

  return (
    <Html lang={language === "cz" ? "cs" : "en"}>
      <Head />
      <Preview>{reminderSubject(props)}</Preview>
      <Body style={{ fontFamily: "sans-serif", padding: "20px" }}>
        <Container>
          <Heading as="h2">{reminderSubject(props)}</Heading>
          {paragraphs.filter(Boolean).map((text) => (
            <Text key={text}>{text}</Text>
          ))}
          {companyName && <Text>{companyName}</Text>}
        </Container>
      </Body>
    </Html>
  );
}

export default InvoiceReminderEmail;
