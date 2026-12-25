import type { Prisma } from "@prisma/client";
import { render } from "@react-email/render";
import { prismadb } from "@/lib/prisma";
import { deliver } from "@/lib/deliver";
import { InvoiceReminderEmail, reminderSubject } from "@/emails/InvoiceReminderEmail";
import { invoicePdfLanguage } from "@/lib/invoices/pdf/i18n";
import { getInvoicePdfStream } from "@/lib/invoices/storage";
import { startOfUtcDay } from "@/lib/invoices/overdue";
import { daysPastDue, reminderDayDue, REMINDER_GRACE_DAYS } from "@/lib/invoices/reminder-schedule";

/** Each reminder takes up to three Inngest steps, and a run may have 1000. The rest follow the next day. */
const MAX_PER_RUN = 300;

const UNPAID = {
  type: "INVOICE",
  status: "OVERDUE",
  balanceDue: { gt: 0 },
  remindersPaused: false,
} satisfies Prisma.InvoicesWhereInput;

/** Who may be reminded, if `amountOwed` leaves something to pay. Without a PDF there is nothing to attach. */
const REMINDABLE = {
  ...UNPAID,
  pdfStorageKey: { not: null },
  account: { deletedAt: null },
} satisfies Prisma.InvoicesWhereInput;

const OWED = {
  balanceDue: true,
  currency: true,
  creditNotes: {
    where: { type: "CREDIT_NOTE", status: { notIn: ["DRAFT", "CANCELLED"] } },
    orderBy: { number: "asc" },
    select: { number: true, currency: true, grandTotal: true },
  },
} satisfies Prisma.InvoicesSelect;

/**
 * What the customer owes: the balance does not include credit notes, so their totals come off. The total and not the
 * balance of a credit note, which is also zero when it was set off. Null: nothing to ask for, or not known, because a
 * credit note is in another currency.
 */
function amountOwed(invoice: Prisma.InvoicesGetPayload<{ select: typeof OWED }>): Prisma.Decimal | null {
  if (invoice.creditNotes.some((note) => note.currency !== invoice.currency)) return null;
  const owed = invoice.creditNotes.reduce((rest, note) => rest.minus(note.grandTotal), invoice.balanceDue);
  return owed.gt(0) ? owed : null;
}

/** The latest email of the invoice sent from the app. Its `to` is stored only once Resend took the mail. */
const LAST_SENT = {
  where: { action: { in: ["SENT", "EMAIL_SENT"] } },
  orderBy: { createdAt: "desc" },
  take: 1,
  select: { meta: true },
} satisfies Prisma.Invoices$activityArgs;

/**
 * Where the reminder goes: to the address the invoice was last emailed to from the app, so that it reaches the same
 * inbox as the invoice. Without such an email, as for an invoice handed over another way, to the account's email.
 */
export function reminderRecipient(invoice: {
  account: { email: string | null };
  activity: { meta: Prisma.JsonValue }[];
}): string | null {
  const meta = invoice.activity[0]?.meta;
  const sentTo = meta && typeof meta === "object" && !Array.isArray(meta) ? meta.to : null;
  if (typeof sentTo === "string" && sentTo.trim()) return sentTo.trim();
  return invoice.account.email?.trim() || null;
}

/** `day` is the day of the schedule, `lastDay` that of the reminder sent before. */
export type DueReminder = { invoiceId: string; day: number; lastDay: number | null };

/** The reminders due at `now`. An empty schedule, the default, means that reminders are off. */
export async function findDueReminders(now: Date): Promise<{ due: DueReminder[]; noEmail: string[] }> {
  const settings = await prismadb.invoice_Settings.findFirst({ select: { reminderDays: true } });
  const schedule = settings?.reminderDays ?? [];
  if (schedule.length === 0) return { due: [], noEmail: [] };

  const oldest = startOfUtcDay(now);
  oldest.setUTCDate(oldest.getUTCDate() - Math.max(...schedule) - REMINDER_GRACE_DAYS);
  const invoices = await prismadb.invoices.findMany({
    where: { ...REMINDABLE, dueDate: { gte: oldest } },
    select: {
      id: true, dueDate: true, lastReminderDay: true, account: { select: { email: true } }, activity: LAST_SENT, ...OWED,
    },
    orderBy: { dueDate: "asc" },
  });

  const due: DueReminder[] = [];
  const noEmail: string[] = [];
  for (const invoice of invoices) {
    const { id, dueDate, lastReminderDay: lastDay } = invoice;
    const day = reminderDayDue(schedule, daysPastDue(dueDate!, now), lastDay);
    if (day === null || !amountOwed(invoice)) continue;
    if (reminderRecipient(invoice)) due.push({ invoiceId: id, day, lastDay });
    else noEmail.push(id);
  }
  return { due: due.slice(0, MAX_PER_RUN), noEmail };
}

/**
 * Takes the reminder before it is sent: of two overlapping runs only one gets it, because the write asks for the
 * `lastReminderDay` this run has read. sendReminder checks the other conditions of REMINDABLE and the amount again.
 */
export async function claimReminder({ invoiceId, day, lastDay }: DueReminder): Promise<boolean> {
  const { count } = await prismadb.invoices.updateMany({
    where: { ...UNPAID, id: invoiceId, lastReminderDay: lastDay },
    data: { lastReminderDay: day },
  });
  return count === 1;
}

/** Gives the reminder back, so that the next run tries again. */
export async function releaseReminder({ invoiceId, day, lastDay }: DueReminder): Promise<void> {
  await prismadb.invoices.updateMany({
    where: { id: invoiceId, lastReminderDay: day },
    data: { lastReminderDay: lastDay },
  });
}

/**
 * Sends a claimed reminder. Null: not sent, because Resend refused it, because of another error before the send or
 * because the invoice was paid or credited meanwhile. Throws when the send may have gone out (no answer, a 5xx): the step then
 * tries again within minutes under the same idempotency key, so Resend sends it at most once.
 */
export async function sendReminder({ invoiceId, day }: DueReminder): Promise<{ to: string; balance: string } | null> {
  const invoice = await prismadb.invoices.findFirst({
    where: { ...REMINDABLE, id: invoiceId, lastReminderDay: day },
    select: {
      number: true, status: true, dueDate: true, ...OWED,
      pdfLanguage: true, pdfStorageKey: true, billingSnapshot: true,
      account: { select: { email: true, billing_country: true } },
      activity: LAST_SENT,
    },
  });
  const to = invoice && reminderRecipient(invoice);
  const owed = invoice && amountOwed(invoice);
  if (!invoice || !to || !owed) return null;

  const settings = await prismadb.invoice_Settings.findFirst({ select: { companyName: true, companyEmail: true } });
  const balance = owed.toString();
  const texts = {
    number: invoice.number ?? "",
    balance,
    creditNotes: invoice.creditNotes.map((note) => note.number ?? ""),
    currency: invoice.currency,
    dueDate: invoice.dueDate!.toISOString().slice(0, 10),
    companyName: settings?.companyName ?? null,
    language: invoicePdfLanguage(invoice),
  };

  let content: Buffer;
  try {
    const chunks: Uint8Array[] = [];
    for await (const chunk of (await getInvoicePdfStream(invoice.pdfStorageKey!)) as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    content = Buffer.concat(chunks);
  } catch (err) {
    console.error(`[INVOICE_REMINDER] no PDF for invoice ${invoiceId}:`, err);
    return null;
  }

  const delivery = await deliver(
    `INVOICE_REMINDER ${invoiceId}`,
    {
      from: process.env.EMAIL_FROM ?? `invoices@${process.env.NEXT_PUBLIC_APP_DOMAIN ?? "nextcrm.app"}`,
      to,
      ...(settings?.companyEmail ? { replyTo: settings.companyEmail } : {}),
      subject: reminderSubject(texts),
      html: await render(InvoiceReminderEmail(texts)),
      attachments: [{ filename: `invoice-${invoice.number ?? invoiceId}.pdf`, content }],
    },
    { idempotencyKey: `invoice-reminder/${invoiceId}/${day}` },
  );
  if (!delivery.sent && !delivery.refused) throw new Error(`reminder not confirmed by Resend: ${delivery.reason}`);
  return delivery.sent ? { to, balance } : null;
}

export async function recordReminder({ invoiceId, day }: DueReminder, sent: { to: string; balance: string }) {
  await prismadb.invoices.update({
    where: { id: invoiceId },
    data: {
      reminderCount: { increment: 1 },
      lastReminderAt: new Date(),
      activity: { create: { action: "REMINDER_SENT", meta: { day, ...sent } } },
    },
  });
}
