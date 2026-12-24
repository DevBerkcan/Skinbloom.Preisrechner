-- Rückweg für 20261224180000_add_public_leads
-- Entfernt Online-Anfragen (Leads), Rate-Limit-Zähler, Webhook-Protokoll sowie
-- die neuen Felder an Mandant und Angebot. Kunden, Preise und bestehende Angebote
-- (Beträge, Zeilen) bleiben erhalten.
-- ACHTUNG: Online-Anfragen und Annahme-Status gehen dabei verloren – vorher sichern.
-- Danach den Eintrag in "_prisma_migrations" löschen:
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224180000_add_public_leads';
BEGIN;
ALTER TABLE "Offer" DROP CONSTRAINT IF EXISTS "Offer_leadId_fkey";
DROP INDEX IF EXISTS "Offer_leadId_idx";
DROP INDEX IF EXISTS "Offer_acceptTokenHash_key";
ALTER TABLE "Offer" DROP COLUMN IF EXISTS "acceptTokenHash",
  DROP COLUMN IF EXISTS "acceptedAt",
  DROP COLUMN IF EXISTS "leadId",
  DROP COLUMN IF EXISTS "validUntil";
DROP TABLE IF EXISTS "WebhookDelivery";
DROP TABLE IF EXISTS "RateLimit";
DROP TABLE IF EXISTS "Lead";
ALTER TABLE "Tenant" DROP COLUMN IF EXISTS "embedOrigins",
  DROP COLUMN IF EXISTS "offerValidityDays",
  DROP COLUMN IF EXISTS "publicEnabled",
  DROP COLUMN IF EXISTS "publicPriceMode",
  DROP COLUMN IF EXISTS "webhookSecret",
  DROP COLUMN IF EXISTS "webhookUrl";
COMMIT;
