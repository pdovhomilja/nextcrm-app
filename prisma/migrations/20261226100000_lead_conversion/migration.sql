-- When a lead was converted, and the deal it became. Existing leads stay empty: which deal came from which lead was
-- never stored, and it is not guessed here.
ALTER TABLE "crm_Leads"
    ADD COLUMN "converted_at" TIMESTAMP(3),
    ADD COLUMN "converted_opportunity_id" UUID;

-- CreateIndex
CREATE INDEX "crm_Leads_converted_opportunity_id_idx" ON "crm_Leads"("converted_opportunity_id");

-- AddForeignKey
ALTER TABLE "crm_Leads" ADD CONSTRAINT "crm_Leads_converted_opportunity_id_fkey" FOREIGN KEY ("converted_opportunity_id") REFERENCES "crm_Opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
