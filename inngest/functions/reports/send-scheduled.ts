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

function isScheduleDue(cron: string, lastSentAt: Date | null): boolean {
  const interval = scheduleIntervalMs(cron);
  if (interval === null) return false;
  if (!lastSentAt) return true;
  return Date.now() - lastSentAt.getTime() >= interval;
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
      const mailFailed = await step.run(`send-report-${schedule.id}`, async () => {
        const owner = await prismadb.users.findUnique({
          where: { id: schedule.createdBy },
          select: { id: true, role: true, userStatus: true },
        });
        if (!owner || owner.userStatus !== "ACTIVE") {
          console.warn(
            `[reportSendScheduled] skipping schedule ${schedule.id}: owner ${schedule.createdBy} missing or not ACTIVE`
          );
          return;
        }
        const role = mapLegacyRole(owner.role);
        const stored = (schedule.recipients as string[]).slice(0, MAX_REPORT_RECIPIENTS);
        const refused = await disallowedRecipients({ id: owner.id, role }, stored);
        const recipients = stored.filter((r) => !refused.includes(r));
        if (recipients.length === 0) {
          console.warn(`[reportSendScheduled] skipping schedule ${schedule.id}: no allowed recipients`);
          return;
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

        const failure = await deliver(`reportSendScheduled ${schedule.id}`, {
          from: process.env.RESEND_FROM_EMAIL!,
          to: recipients,
          subject: `Report: ${schedule.reportConfig.name}`,
          text: `Your scheduled report "${schedule.reportConfig.name}" is attached.`,
          attachments,
        });
        // One message for all recipients, so nobody got it. lastSentAt stays, and the next run (15 minutes) tries again.
        if (failure) return true;

        await prismadb.crm_Report_Schedule.update({
          where: { id: schedule.id },
          data: { lastSentAt: new Date() },
        });
      });
      if (mailFailed) notSent++;
    }

    return { processed: dueSchedules.length, notSent };
  }
);
