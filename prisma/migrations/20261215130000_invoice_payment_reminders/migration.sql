-- Days after the due date on which a reminder is sent. Empty: no reminders
ALTER TABLE "Invoice_Settings" ADD COLUMN "reminderDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

ALTER TABLE "Invoices" ADD COLUMN "reminderCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastReminderAt" TIMESTAMP(3),
ADD COLUMN "lastReminderDay" INTEGER,
ADD COLUMN "remindersPaused" BOOLEAN NOT NULL DEFAULT false;
