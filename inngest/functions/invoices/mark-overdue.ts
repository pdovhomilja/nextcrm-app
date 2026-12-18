import { inngest } from "@/inngest/client";
import { markOverdueInvoices } from "@/lib/invoices/mark-overdue";

// Invoices spec §5.5. At noon UTC the due day has ended in every time zone, so no
// invoice turns overdue while its customer can still pay on time.
export const invoicesMarkOverdue = inngest.createFunction(
  {
    id: "invoices-mark-overdue",
    name: "Invoices: Mark overdue",
    triggers: [{ cron: "0 12 * * *" }],
  },
  async ({ step }) => {
    const marked = await step.run("mark-overdue", () => markOverdueInvoices(new Date()));
    return { marked };
  },
);
