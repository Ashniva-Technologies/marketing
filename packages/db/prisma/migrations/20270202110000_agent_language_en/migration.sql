-- The app and its AI answer in English only.
ALTER TABLE "agent_settings" ALTER COLUMN "language" SET DEFAULT 'en';
UPDATE "agent_settings" SET "language" = 'en' WHERE "language" = 'hinglish';
