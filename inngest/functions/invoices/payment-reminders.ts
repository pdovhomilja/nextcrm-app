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
        console.warn(`[INVOICE_REMINDER] the account has no email, invoices: ${found.noEmail.join(", ")}`);
      }
      return found;
    });

    let sent = 0;
    for (const reminder of due) {
      const id = reminder.invoiceId;
      // Steps of their own: a retry repeats only the one that failed, and Resend knows
      // the key of a mail it already accepted.
      if (!(await step.run(`claim-${id}`, () => claimReminder(reminder)))) continue;
      const mail = await step.run(`send-${id}`, () => sendReminder(reminder));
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
