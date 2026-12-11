-- CreateTable
CREATE TABLE "hook_subscriptions" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "workspaceId" TEXT,
    "apiKeyId" TEXT,
    "event" TEXT NOT NULL,
    "targetUrlEnc" TEXT NOT NULL,
    "urlHint" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'api',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "cursorAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastDeliveryAt" TIMESTAMP(3),
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "failuresInRow" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hook_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hook_deliveries" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hook_subscriptions_orgId_idx" ON "hook_subscriptions"("orgId");

-- CreateIndex
CREATE INDEX "hook_subscriptions_active_event_idx" ON "hook_subscriptions"("active", "event");

-- CreateIndex
CREATE UNIQUE INDEX "hook_deliveries_subscriptionId_eventId_key" ON "hook_deliveries"("subscriptionId", "eventId");

-- CreateIndex
CREATE INDEX "hook_deliveries_status_nextAttemptAt_idx" ON "hook_deliveries"("status", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "hook_subscriptions" ADD CONSTRAINT "hook_subscriptions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hook_deliveries" ADD CONSTRAINT "hook_deliveries_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "hook_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
