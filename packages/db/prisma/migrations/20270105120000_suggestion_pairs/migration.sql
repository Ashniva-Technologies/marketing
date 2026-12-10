-- Balanced budget moves: a cut and the increase it funds share a pair key and are approved together.
ALTER TABLE "rule_suggestions" ADD COLUMN "pairKey" TEXT;

CREATE INDEX "rule_suggestions_pairKey_idx" ON "rule_suggestions"("pairKey");
