-- Rückweg für 20261224170000_add_offers (Prisma führt diese Datei nicht automatisch aus).
-- Ausführen mit: psql "$DATABASE_URL" -f down.sql
-- danach: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261224170000_add_offers';
-- Achtung: eingefrorene Angebote gehen verloren. Kunden behalten selectedAreas/totalPrice/discountPercent.
BEGIN;
DROP TABLE IF EXISTS "Offer";
COMMIT;
