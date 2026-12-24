-- The status word a sender used, as received, on the lead itself
ALTER TABLE "leads" ADD COLUMN "externalStatus" TEXT;
ALTER TABLE "leads" ADD COLUMN "externalStatusAt" TIMESTAMP(3);

-- Per-lead status timeline
CREATE TABLE "lead_status_events" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorKind" TEXT NOT NULL,
    "actorId" TEXT,
    "via" TEXT,
    "field" TEXT NOT NULL DEFAULT 'stage',
    "fromValue" TEXT,
    "toValue" TEXT,
    "stageFrom" "LeadStatus",
    "stageTo" "LeadStatus",
    "externalStatus" TEXT,

    CONSTRAINT "lead_status_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "lead_status_events_leadId_at_idx" ON "lead_status_events"("leadId", "at");
CREATE INDEX "lead_status_events_workspaceId_field_at_idx" ON "lead_status_events"("workspaceId", "field", "at");

ALTER TABLE "lead_status_events" ADD CONSTRAINT "lead_status_events_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
