-- A payment can be recorded by a plugin instead of a user. The number the plugin gives it is unique per plugin.
-- deletedAt marks a deleted plugin payment: the row stays, so that the plugin does not record the payment again.
ALTER TABLE "Invoice_Payments"
  ALTER COLUMN "createdBy" DROP NOT NULL,
  ADD COLUMN "pluginId" TEXT,
  ADD COLUMN "externalId" TEXT,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Exactly one author. Existing rows all have a user and no plugin.
ALTER TABLE "Invoice_Payments"
  ADD CONSTRAINT "invoice_payments_one_author"
  CHECK (("createdBy" IS NULL) <> ("pluginId" IS NULL)),
  ADD CONSTRAINT "invoice_payments_plugin_external_id"
  CHECK (("pluginId" IS NULL) = ("externalId" IS NULL));

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_Payments_pluginId_externalId_key" ON "Invoice_Payments"("pluginId", "externalId");
