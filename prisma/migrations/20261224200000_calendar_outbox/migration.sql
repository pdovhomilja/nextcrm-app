-- Meeting changes on their way to Inngest: a row left here was not taken, and the retry job sends it again
CREATE TABLE "crm_CalendarOutbox" (
    "id" UUID NOT NULL,
    "activityId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_CalendarOutbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "crm_CalendarOutbox_activityId_idx" ON "crm_CalendarOutbox"("activityId");

ALTER TABLE "crm_CalendarOutbox" ADD CONSTRAINT "crm_CalendarOutbox_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "crm_Activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
