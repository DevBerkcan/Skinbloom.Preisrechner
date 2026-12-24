-- Rückweg für 20261224140000_add_tenant_financing (Prisma führt diese Datei nicht automatisch aus).
-- Ausführen mit: psql "$DATABASE_URL" -f down.sql
-- danach: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224140000_add_tenant_financing';
-- Achtung: Finanzierungs-Einstellungen gehen verloren; Preise, Leistungen und Kunden bleiben.
BEGIN;
DROP TABLE IF EXISTS "TenantFinancing";
COMMIT;
