-- An entry without an actor was made by the system, such as the daily overdue job
ALTER TABLE "Invoice_Activity" ALTER COLUMN "actorId" DROP NOT NULL;
