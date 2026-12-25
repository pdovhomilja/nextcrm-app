-- What EN 16931 needs on an invoice line: the unit code, and the VAT category with its exemption reason.
-- Existing rows stay empty.
ALTER TABLE "crm_Products" ADD COLUMN "unit_code" VARCHAR(3);

ALTER TABLE "Invoice_TaxRates"
    ADD COLUMN "vatCategory" VARCHAR(2),
    ADD COLUMN "exemptionReason" TEXT,
    ADD COLUMN "vatexCode" VARCHAR(40);

ALTER TABLE "Invoice_LineItems"
    ADD COLUMN "unitCode" VARCHAR(3),
    ADD COLUMN "vatCategory" VARCHAR(2),
    ADD COLUMN "exemptionReason" TEXT,
    ADD COLUMN "vatexCode" VARCHAR(40);

ALTER TABLE "Invoice_ScheduleLineItems"
    ADD COLUMN "unitCode" VARCHAR(3),
    ADD COLUMN "vatCategory" VARCHAR(2),
    ADD COLUMN "exemptionReason" TEXT,
    ADD COLUMN "vatexCode" VARCHAR(40);
