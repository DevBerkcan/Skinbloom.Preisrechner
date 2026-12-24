-- Rückweg für 20261224120000_add_service_packages (Prisma führt diese Datei nicht automatisch aus).
-- Ausführen mit: psql "$DATABASE_URL" -f down.sql
-- danach: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224120000_add_service_packages';
-- Achtung: Paket-Markierungen und Paket-Inhalte gehen dabei verloren; Preise und Leistungen bleiben.
BEGIN;
DROP TABLE IF EXISTS "PackageItem";
ALTER TABLE "TenantService" DROP COLUMN IF EXISTS "isPackage", DROP COLUMN IF EXISTS "sessions";
COMMIT;
