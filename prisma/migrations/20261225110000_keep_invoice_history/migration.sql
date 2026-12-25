-- An invoice with payments or activity can no longer be deleted together with them.
ALTER TABLE "Invoice_Payments" DROP CONSTRAINT "Invoice_Payments_invoiceId_fkey";
ALTER TABLE "Invoice_Payments" ADD CONSTRAINT "Invoice_Payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Invoice_Activity" DROP CONSTRAINT "Invoice_Activity_invoiceId_fkey";
ALTER TABLE "Invoice_Activity" ADD CONSTRAINT "Invoice_Activity_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
