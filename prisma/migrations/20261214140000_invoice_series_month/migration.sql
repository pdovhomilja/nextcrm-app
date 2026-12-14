-- The month of the last number, so that a monthly series restarts at 1 in a new month
ALTER TABLE "Invoice_Series" ADD COLUMN "currentMonth" INTEGER;
