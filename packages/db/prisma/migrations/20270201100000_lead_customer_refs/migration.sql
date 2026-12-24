-- Reference ids from the CRM (the CRM is the system of record), repeat-lead links and a phone key

ALTER TABLE "leads"
  ADD COLUMN "leadNo" TEXT,
  ADD COLUMN "customerId" TEXT,
  ADD COLUMN "patientId" TEXT,
  ADD COLUMN "bookingId" TEXT,
  ADD COLUMN "deploymentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "renewalIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "invoiceNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "previousLeadId" TEXT,
  ADD COLUMN "customerType" TEXT,
  ADD COLUMN "leadType" TEXT,
  ADD COLUMN "requirementType" TEXT,
  ADD COLUMN "preferredStaff" TEXT,
  ADD COLUMN "originalSource" TEXT,
  ADD COLUMN "currentSource" TEXT,
  ADD COLUMN "phoneKey" TEXT;

CREATE INDEX "leads_workspaceId_phoneKey_idx" ON "leads"("workspaceId", "phoneKey");
CREATE INDEX "leads_workspaceId_customerId_idx" ON "leads"("workspaceId", "customerId");

-- The last 10 digits of the phone, whoever writes it (every place that creates a lead).
CREATE FUNCTION lead_phone_key() RETURNS trigger AS $$
DECLARE digits TEXT;
BEGIN
  digits := regexp_replace(COALESCE(NEW."phone", ''), '\D', '', 'g');
  IF length(digits) >= 7 THEN
    NEW."phoneKey" := right(digits, 10);
  ELSE
    NEW."phoneKey" := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER lead_phone_key_trigger BEFORE INSERT OR UPDATE OF "phone" ON "leads"
  FOR EACH ROW EXECUTE FUNCTION lead_phone_key();

UPDATE "leads" SET "phoneKey" = right(regexp_replace("phone", '\D', '', 'g'), 10)
  WHERE "phone" IS NOT NULL AND length(regexp_replace("phone", '\D', '', 'g')) >= 7;
