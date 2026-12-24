import { inngest } from "@/inngest/client";
import { findDueSchedules, runSchedules } from "@/lib/invoices/schedules";

const BATCH = 50; // a step per schedule could pass Inngest's limit of 1000 steps

// Early in the morning in Prague, so that the drafts are there when the office opens.
// Creates drafts only: a person issues them.
export const invoicesRecurring = inngest.createFunction(
  {
    id: "invoices-recurring",
    name: "Invoices: Recurring",
    triggers: [{ cron: "0 5 * * *" }],
  },
  async ({ step }) => {
    const due = await step.run("find-due", () => findDueSchedules(new Date()));
    let created = 0;
    const failed: string[] = [];
    for (let i = 0; i < due.length; i += BATCH) {
      const batch = await step.run(`create-${i}`, () => runSchedules(due.slice(i, i + BATCH), new Date()));
      created += batch.created;
      failed.push(...batch.failed);
    }
    return { due: due.length, created, failed };
  },
);
