-- Recurring invoices: a template with dates, from which the daily job creates draft invoices
CREATE TYPE "Invoice_Schedule_Frequency" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

CREATE TABLE "Invoice_Schedules" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "seriesId" UUID,
    "currency" VARCHAR(3) NOT NULL,
    "publicNotes" TEXT,
    "internalNotes" TEXT,
    "frequency" "Invoice_Schedule_Frequency" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "nextRunDate" DATE,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "lastProblem" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" UUID,

    CONSTRAINT "Invoice_Schedules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Invoice_ScheduleLineItems" (
    "id" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "productId" UUID,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(14,4) NOT NULL,
    "unitPrice" DECIMAL(14,4) NOT NULL,
    "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "taxRateId" UUID,

    CONSTRAINT "Invoice_ScheduleLineItems_pkey" PRIMARY KEY ("id")
);

-- Existing invoices keep NULL in both columns, and the unique index below does not compare NULLs
ALTER TABLE "Invoices" ADD COLUMN "scheduleId" UUID,
ADD COLUMN "scheduledFor" DATE;

CREATE INDEX "Invoice_Schedules_createdBy_idx" ON "Invoice_Schedules"("createdBy");
CREATE INDEX "Invoice_Schedules_accountId_idx" ON "Invoice_Schedules"("accountId");
CREATE INDEX "Invoice_Schedules_nextRunDate_idx" ON "Invoice_Schedules"("nextRunDate");
CREATE INDEX "Invoice_ScheduleLineItems_scheduleId_idx" ON "Invoice_ScheduleLineItems"("scheduleId");
CREATE INDEX "Invoice_ScheduleLineItems_productId_idx" ON "Invoice_ScheduleLineItems"("productId");
CREATE INDEX "Invoice_ScheduleLineItems_taxRateId_idx" ON "Invoice_ScheduleLineItems"("taxRateId");

-- One invoice per date of a schedule
CREATE UNIQUE INDEX "Invoices_scheduleId_scheduledFor_key" ON "Invoices"("scheduleId", "scheduledFor");

ALTER TABLE "Invoices" ADD CONSTRAINT "Invoices_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Invoice_Schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice_Schedules" ADD CONSTRAINT "Invoice_Schedules_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "Users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice_Schedules" ADD CONSTRAINT "Invoice_Schedules_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "crm_Accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice_Schedules" ADD CONSTRAINT "Invoice_Schedules_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Invoice_Series"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice_Schedules" ADD CONSTRAINT "Invoice_Schedules_currency_fkey" FOREIGN KEY ("currency") REFERENCES "Currency"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Invoice_ScheduleLineItems" ADD CONSTRAINT "Invoice_ScheduleLineItems_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "Invoice_Schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Invoice_ScheduleLineItems" ADD CONSTRAINT "Invoice_ScheduleLineItems_productId_fkey" FOREIGN KEY ("productId") REFERENCES "crm_Products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice_ScheduleLineItems" ADD CONSTRAINT "Invoice_ScheduleLineItems_taxRateId_fkey" FOREIGN KEY ("taxRateId") REFERENCES "Invoice_TaxRates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
