-- Rückweg für 20261224160000_add_customer_discount (Prisma führt diese Datei nicht automatisch aus).
-- Ausführen mit: psql "$DATABASE_URL" -f down.sql
-- danach: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224160000_add_customer_discount';
-- Achtung: der gespeicherte Rabatt je Kunde geht verloren; übrige Kundendaten bleiben.
BEGIN;
ALTER TABLE "Customer" DROP COLUMN IF EXISTS "discountPercent";
COMMIT;
