import { createHash } from "node:crypto";
import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";
import { deliver } from "@/lib/deliver";
import { generateCSV } from "@/actions/reports/export-csv";
import { parseSearchParamsToFilters } from "@/actions/reports/types";
import * as salesActions from "@/actions/reports/sales";
import * as leadsActions from "@/actions/reports/leads";
import * as accountsActions from "@/actions/reports/accounts";
import * as activityActions from "@/actions/reports/activity";
import * as campaignsActions from "@/actions/reports/campaigns";
import * as usersActions from "@/actions/reports/users";
import { getReportScope } from "@/lib/authz/scopes/report-scope";
import type { ReportScope } from "@/lib/authz/scopes/report-scope";
import { mapLegacyRole } from "@/lib/authz/roles";
import { MAX_REPORT_RECIPIENTS, disallowedRecipients, scheduleIntervalMs } from "@/lib/reports/schedule-rules";

export async function getReportData(category: string, filters: any, scope: ReportScope) {
  switch (category) {
    case "sales": return { data: await salesActions.getOppsByMonth(filters, scope), headers: ["Month", "Opportunities"] as [string, string] };
    case "leads": return { data: await leadsActions.getNewLeads(filters, scope), headers: ["Month", "Leads"] as [string, string] };
    case "accounts": return { data: await accountsActions.getNewAccounts(filters, scope), headers: ["Month", "Accounts"] as [string, string] };
    case "activity": return { data: await activityActions.getTasksByAssignee(filters, scope), headers: ["Assignee", "Tasks"] as [string, string] };
    case "campaigns": {
      const perf = await campaignsActions.getCampaignPerformance(filters, scope);
      return { data: [{ name: "Sent", Number: perf.sent }, { name: "Opened", Number: perf.opened }, { name: "Clicked", Number: perf.clicked }], headers: ["Metric", "Count"] as [string, string] };
    }
    case "users": {
      if (!scope.allowUserDirectory) {
        return { data: [], headers: ["Month", "Users"] as [string, string] };
      }
      return { data: await usersActions.getUserGrowth(filters), headers: ["Month", "Users"] as [string, string] };
    }
    default: return { data: [], headers: ["Name", "Value"] as [string, string] };
  }
}

const GIVE_UP_MS = 24 * 60 * 60 * 1000;

// step.run can hand dates over as text.
function isScheduleDue(cron: string, lastSentAt: Date | string | null): boolean {
  const interval = scheduleIntervalMs(cron);
  if (interval === null) return false;
  if (!lastSentAt) return true;
  return Date.now() - new Date(lastSentAt).getTime() >= interval;
}

export const reportSendScheduled = inngest.createFunction(
  {
    id: "report-send-scheduled",
    name: "Reports: Send Scheduled",
    triggers: [{ cron: "*/15 * * * *" }],
  },
  async ({ step }: { step: any }) => {
    const schedules = await step.run("find-due-schedules", async () => {
      return prismadb.crm_Report_Schedule.findMany({
        where: { isActive: true },
        include: { reportConfig: true },
      });
    });

    const unsupported = schedules.filter((s: any) => scheduleIntervalMs(s.cronExpression) === null);
    if (unsupported.length > 0) {
      console.warn(
        `[reportSendScheduled] not sending schedules with an unsupported cron: ${unsupported.map((s: any) => s.id).join(", ")}`
      );
    }

    const dueSchedules = schedules.filter((s: any) => isScheduleDue(s.cronExpression, s.lastSentAt));
    if (dueSchedules.length === 0) return { processed: 0 };

    let notSent = 0;
    for (const schedule of dueSchedules) {
      const outcome = await step.run(`send-report-${schedule.id}`, async () => {
        const owner = await prismadb.users.findUnique({
          where: { id: schedule.createdBy },
          select: { id: true, role: true, userStatus: true },
        });
        if (!owner || owner.userStatus !== "ACTIVE") {
          console.warn(
            `[reportSendScheduled] skipping schedule ${schedule.id}: owner ${schedule.createdBy} missing or not ACTIVE`
          );
          return "skipped";
        }
        const role = mapLegacyRole(owner.role);
        const stored = (schedule.recipients as string[]).slice(0, MAX_REPORT_RECIPIENTS);
        const refused = await disallowedRecipients({ id: owner.id, role }, stored);
        const recipients = stored.filter((r) => !refused.includes(r));
        if (recipients.length === 0) {
          console.warn(`[reportSendScheduled] skipping schedule ${schedule.id}: no allowed recipients`);
          return "skipped";
        }
        const scope = getReportScope({ id: owner.id, role });

        const filtersRaw = schedule.reportConfig.filters as Record<string, string>;
        const params = new URLSearchParams(filtersRaw);
        const filters = parseSearchParamsToFilters(params);
        const { data, headers } = await getReportData(schedule.reportConfig.category, filters, scope);

        const attachments: { filename: string; content: string | Buffer }[] = [];

        if (schedule.format === "csv" || schedule.format === "both") {
          const csv = generateCSV(data, headers);
          attachments.push({ filename: `${schedule.reportConfig.category}-report.csv`, content: csv });
        }

        if (schedule.format === "pdf" || schedule.format === "both") {
          const { generatePDF } = await import("@/actions/reports/export-pdf");
          const dateRange = `${filtersRaw.from ?? "all"} to ${filtersRaw.to ?? "now"}`;
          const pdfBuffer = await generatePDF(schedule.reportConfig.name, dateRange, data, headers as [string, string]);
          attachments.push({ filename: `${schedule.reportConfig.category}-report.pdf`, content: pdfBuffer });
        }

        // The same report to the same people keeps its key until lastSentAt moves, so Resend mails it once even when
        // an answer or the write of lastSentAt gets lost.
        const group = createHash("sha256").update(JSON.stringify([...recipients].sort())).digest("hex");
        const lastSentAt = schedule.lastSentAt && new Date(schedule.lastSentAt);
        const result = await deliver(
          `reportSendScheduled ${schedule.id}`,
          {
            from: process.env.RESEND_FROM_EMAIL!,
            to: recipients,
            subject: `Report: ${schedule.reportConfig.name}`,
            text: `Your scheduled report "${schedule.reportConfig.name}" is attached.`,
            attachments,
          },
          { idempotencyKey: `report/${schedule.id}/${lastSentAt ? lastSentAt.toISOString() : "first"}/${group}` },
        );
        if (result.sent) return "sent";

        const due = lastSentAt
          ? lastSentAt.getTime() + scheduleIntervalMs(schedule.cronExpression)!
          : new Date(schedule.createdAt).getTime();
        // One message for all recipients, so nobody got it. The next run (15 minutes) tries again.
        if (Date.now() - due < GIVE_UP_MS) return "retry";
        console.error(`[reportSendScheduled ${schedule.id}] gave up after 24 hours, next try on the next date`);
        return "gaveUp";
      });

      if (outcome === "retry" || outcome === "gaveUp") notSent++;
      // A step of its own: when this write fails, Inngest repeats it without mailing again.
      if (outcome === "sent" || outcome === "gaveUp") {
        await step.run(`close-report-${schedule.id}`, async () => {
          await prismadb.crm_Report_Schedule.update({
            where: { id: schedule.id },
            data: { lastSentAt: new Date() },
          });
        });
      }
    }

    return { processed: dueSchedules.length, notSent };
  }
);
