-- Sales / operation status model on leads. All columns are nullable or defaulted; `status` is not touched.
ALTER TABLE "leads" ADD COLUMN "salesStatus" TEXT,
ADD COLUMN "opsStatus" TEXT,
ADD COLUMN "marketingClass" TEXT,
ADD COLUMN "opsOutcome" TEXT,
ADD COLUMN "lostReason" TEXT,
ADD COLUMN "lostArea" TEXT,
ADD COLUMN "lostRemarks" TEXT,
ADD COLUMN "lostReasonMissing" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "serviceStatus" TEXT,
ADD COLUMN "paymentStatus" TEXT,
ADD COLUMN "qualifiedAt" TIMESTAMP(3),
ADD COLUMN "forwardedAt" TIMESTAMP(3),
ADD COLUMN "bookingConfirmedAt" TIMESTAMP(3),
ADD COLUMN "deployedAt" TIMESTAMP(3),
ADD COLUMN "paidAt" TIMESTAMP(3),
ADD COLUMN "cancelledAfterBookingAt" TIMESTAMP(3),
ADD COLUMN "lostAt" TIMESTAMP(3),
ADD COLUMN "bookingValue" DECIMAL(14,2),
ADD COLUMN "paidAmount" DECIMAL(14,2),
ADD COLUMN "nextFollowUpAt" TIMESTAMP(3),
ADD COLUMN "duplicateOfLeadId" TEXT;

CREATE INDEX "leads_workspaceId_salesStatus_idx" ON "leads"("workspaceId", "salesStatus");
CREATE INDEX "leads_workspaceId_opsStatus_idx" ON "leads"("workspaceId", "opsStatus");
CREATE INDEX "leads_workspaceId_lostArea_idx" ON "leads"("workspaceId", "lostArea");

ALTER TABLE "lead_status_events" ADD COLUMN "lostReason" TEXT,
ADD COLUMN "remarks" TEXT;

ALTER TABLE "lead_settings" ADD COLUMN "statusModel" TEXT NOT NULL DEFAULT 'SIMPLE';
