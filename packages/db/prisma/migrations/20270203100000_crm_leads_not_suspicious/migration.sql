-- Leads read from the client's own CRM carry no phone or email (the CRM keeps them), so "no contact details" is not a sign of a fake lead.
-- Only leads marked for that reason alone; a label set by a person stays.
UPDATE "leads" l
SET "quality" = 'VALID', "qualityScore" = 0, "qualityReasons" = '{}'
FROM "lead_sources" s
WHERE s."id" = l."leadSourceId" AND s."kind" = 'PULL'
  AND l."quality" = 'SUSPICIOUS' AND NOT l."qualityOverride"
  AND l."qualityReasons" = ARRAY['No email or phone to follow up on'];
