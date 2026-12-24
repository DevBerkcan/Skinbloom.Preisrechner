-- Rückweg für 20261224150000_add_privacy (Prisma führt diese Datei nicht automatisch aus).
-- Ausführen mit: psql "$DATABASE_URL" -f down.sql
-- danach: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224150000_add_privacy';
-- ACHTUNG: löscht Gesundheitsangaben samt Einwilligungen, Zugriffsprotokoll, Rechtstexte,
-- Datenschutzhinweise und Löschfristen. Vorher sichern, falls nötig. Übrige Kundendaten bleiben.
BEGIN;
DROP TABLE IF EXISTS "AuditLog";
DROP TABLE IF EXISTS "LegalPage";
ALTER TABLE "Customer"
  DROP COLUMN IF EXISTS "healthInfo",
  DROP COLUMN IF EXISTS "healthConsentAt",
  DROP COLUMN IF EXISTS "healthConsentVersion",
  DROP COLUMN IF EXISTS "healthConsentAdminId";
ALTER TABLE "Tenant"
  DROP COLUMN IF EXISTS "healthFieldEnabled",
  DROP COLUMN IF EXISTS "privacyNotice",
  DROP COLUMN IF EXISTS "retentionMonths";
COMMIT;
