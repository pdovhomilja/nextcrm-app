import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { embedAccount } from "@/inngest/functions/embed-account";
import { embedContact } from "@/inngest/functions/embed-contact";
import { embedLead } from "@/inngest/functions/embed-lead";
import { embedOpportunity } from "@/inngest/functions/embed-opportunity";
import { embedBackfill } from "@/inngest/functions/embed-backfill";
import { emailSyncAll } from "@/inngest/functions/emails/sync-all";
import { emailSyncAccount } from "@/inngest/functions/emails/sync-account";
import { embedEmail } from "@/inngest/functions/emails/embed-email";
import { emailLinkCrm } from "@/inngest/functions/emails/link-crm";
import { enrichContact, enrichContactCancelled } from "@/inngest/functions/enrich-contact";
import { enrichContactsBulk } from "@/inngest/functions/enrich-contacts-bulk";
import { enrichTarget } from "@/inngest/functions/enrich-target";
import { enrichTargetsBulk } from "@/inngest/functions/enrich-targets-bulk";
import { enrichTargetContact } from "@/inngest/functions/enrich-target-contact";
import { runEnrichmentAgent } from "@/inngest/functions/run-enrichment-agent";
import { campaignScheduleSend } from "@/inngest/functions/campaigns/schedule-send";
import { campaignSendStep } from "@/inngest/functions/campaigns/send-step";
import { campaignProcessFollowUp } from "@/inngest/functions/campaigns/process-follow-up";
import { campaignSendNow } from "@/inngest/functions/campaigns/send-now";
import { reportSendScheduled } from "@/inngest/functions/reports/send-scheduled";
import { qualifiedCadence } from "@/inngest/functions/crm/qualified-cadence";
import { killRule } from "@/inngest/functions/crm/kill-rule";
import { careTasks } from "@/inngest/functions/crm/care-tasks";
import { recycleTargets } from "@/inngest/functions/crm/recycle-targets";
import { renewalReminders } from "@/inngest/functions/crm/renewal-reminders";
import { invoicesMarkOverdue } from "@/inngest/functions/invoices/mark-overdue";
import { invoicesPaymentReminders } from "@/inngest/functions/invoices/payment-reminders";
import { invoicesRecurring } from "@/inngest/functions/invoices/recurring";
import { calendarProcessEvent } from "@/inngest/functions/calendar/process-event";
import { googleCalendarSyncAll } from "@/inngest/functions/calendar/google-sync-all";
import { googleCalendarSyncConnection } from "@/inngest/functions/calendar/google-sync-connection";
import { calendarOutboundSync } from "@/inngest/functions/calendar/outbound-sync";
import { calendarOutboundRetry } from "@/inngest/functions/calendar/outbound-retry";
import { enrichDocument } from "@/inngest/functions/documents/enrich-document";
import { generateDocumentThumbnail } from "@/inngest/functions/documents/generate-thumbnail";
import { syncExchangeRates } from "@/inngest/functions/ecb/sync-exchange-rates";
import { getPluginFunctions } from "@/lib/plugins/inngest";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    embedAccount,
    embedContact,
    embedLead,
    embedOpportunity,
    embedBackfill,
    emailSyncAll,
    emailSyncAccount,
    embedEmail,
    emailLinkCrm,
    enrichContact,
    enrichContactCancelled,
    enrichContactsBulk,
    enrichTarget,
    enrichTargetsBulk,
    enrichTargetContact,
    runEnrichmentAgent,
    campaignScheduleSend,
    campaignSendStep,
    campaignProcessFollowUp,
    campaignSendNow,
    reportSendScheduled,
    qualifiedCadence,
    killRule,
    careTasks,
    recycleTargets,
    renewalReminders,
    invoicesMarkOverdue,
    invoicesPaymentReminders,
    invoicesRecurring,
    calendarProcessEvent,
    googleCalendarSyncAll,
    googleCalendarSyncConnection,
    calendarOutboundSync,
    calendarOutboundRetry,
    enrichDocument,
    generateDocumentThumbnail,
    syncExchangeRates,
    ...getPluginFunctions(),
  ],
});
