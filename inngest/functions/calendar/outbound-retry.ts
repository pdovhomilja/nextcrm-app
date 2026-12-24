import { inngest } from "@/inngest/client";
import { prismadb } from "@/lib/prisma";

// A younger change may still be on its way: emitCalendarOutbound does not wait for a slow send
const GRACE_MS = 5 * 60_000;

/** Sends again the meeting changes that Inngest did not take when they were saved. */
export const calendarOutboundRetry = inngest.createFunction(
  {
    id: "crm-calendar-outbound-retry",
    name: "CRM: Calendar outbound retry",
    triggers: [{ cron: "*/15 * * * *" }],
  },
  async () => {
    const rows = await prismadb.crm_CalendarOutbox.findMany({ orderBy: { createdAt: "desc" } });
    // One event per meeting, for its newest change: two at once could both insert it into Google
    const newest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!newest.has(row.activityId)) newest.set(row.activityId, row);
    const lost = Array.from(newest.values()).filter((row) => row.createdAt.getTime() < Date.now() - GRACE_MS);
    if (lost.length === 0) return { resent: 0 };

    // The event id is the first send's, so Inngest drops the event if it did take that one.
    // "upsert" also covers a cancelled or deleted meeting: the sync reads that from the meeting itself.
    await inngest.send(
      lost.map(({ id, activityId }) => ({
        id,
        name: "crm/calendar.outbound-sync" as const,
        data: { activityId, action: "upsert" as const },
      }))
    );
    const resent = new Set(lost.map((row) => row.activityId));
    await prismadb.crm_CalendarOutbox.deleteMany({
      where: { id: { in: rows.filter((row) => resent.has(row.activityId)).map((row) => row.id) } },
    });
    return { resent: lost.length };
  }
);
