import { inngest } from "@/inngest/client";
import { claimReminder, findDueReminders, recordReminder, releaseReminder, sendReminder } from "@/lib/invoices/reminders";

// An hour after invoices-mark-overdue, which decides who is late. Off until an admin
// sets the days in the invoice settings.
export const invoicesPaymentReminders = inngest.createFunction(
  {
    id: "invoices-payment-reminders",
    name: "Invoices: Payment reminders",
    triggers: [{ cron: "0 13 * * *" }],
  },
  async ({ step }) => {
    const { due, noEmail } = await step.run("find-due", async () => {
      const found = await findDueReminders(new Date());
      // Inside the step: Inngest runs the code between the steps again for each of them
      if (found.noEmail.length > 0) {
        console.warn(`[INVOICE_REMINDER] no email to send to (none sent from the app, none on the account), invoices: ${found.noEmail.join(", ")}`);
      }
      return found;
    });

    let sent = 0;
    for (const reminder of due) {
      const id = reminder.invoiceId;
      // Steps of their own: a retry repeats only the one that failed, and Resend knows
      // the key of a mail it already accepted.
      if (!(await step.run(`claim-${id}`, () => claimReminder(reminder)))) continue;
      let mail;
      try {
        mail = await step.run(`send-${id}`, () => sendReminder(reminder));
      } catch (err) {
        // Out of retries without a clear answer: the mail may be out, so the reminder stays taken and is not sent
        // again. Not counted either, because nobody knows. The others in the run still go. Logged in a step, as
        // the code between steps runs again for each later one.
        const reason = (err as Error).message;
        await step.run(`unconfirmed-${id}`, () => {
          console.error(`[INVOICE_REMINDER] reminder of invoice ${id} not confirmed, not sent again: ${reason}`);
        });
        continue;
      }
      if (mail) {
        await step.run(`record-${id}`, () => recordReminder(reminder, mail));
        sent++;
      } else {
        await step.run(`release-${id}`, () => releaseReminder(reminder));
      }
    }
    return { due: due.length, sent, noEmail: noEmail.length };
  },
);
