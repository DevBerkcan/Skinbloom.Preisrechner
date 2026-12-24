-- Rückweg für 20261225100000_neutral_model (manuell ausführen, z. B. psql -f down.sql).
--
-- ACHTUNG: Danach sind verloren:
--   * Begriffe, Dimension (Bezeichnung und Werte), Branche und Staffelgrenzen der Mandanten
--   * Preisarten, Einheiten, Mengen-Grenzen, Zuschläge, Mindestpreise, Intervalle, "ab"-Kennzeichen
--     und Beispielpreis-Markierung der Leistungen
--   * alle Bedingungen zwischen Leistungen
--   * wiederkehrende Summen und "ab"-Kennzeichen gespeicherter Angebote
-- Leistungen, Preise (Einzel-, Staffel-, Paketpreise), Kunden und Angebotsbeträge bleiben erhalten.
-- Leistungen mit Preisart Menge, Zuschlag oder wiederkehrend rechnet der alte Stand als Staffel-
-- Einzelpreis – vorher prüfen, ob es solche Leistungen gibt:
--   SELECT "tenantId", count(*) FROM "TenantService"
--   WHERE "priceType" <> 'tiered' OR "recurringInterval" IS NOT NULL OR "minPrice" IS NOT NULL
--   GROUP BY 1;

BEGIN;

ALTER TABLE "ServiceCondition" DROP CONSTRAINT "ServiceCondition_tenantId_fkey";
ALTER TABLE "ServiceCondition" DROP CONSTRAINT "ServiceCondition_serviceId_fkey";
ALTER TABLE "ServiceCondition" DROP CONSTRAINT "ServiceCondition_targetId_fkey";
DROP TABLE "ServiceCondition";

ALTER TABLE "TenantService"
  DROP COLUMN "isExample",
  DROP COLUMN "minPrice",
  DROP COLUMN "priceFrom",
  DROP COLUMN "priceType",
  DROP COLUMN "quantityMax",
  DROP COLUMN "quantityMin",
  DROP COLUMN "quantityStep",
  DROP COLUMN "recurringInterval",
  DROP COLUMN "surchargePercent",
  DROP COLUMN "unit";

ALTER TABLE "Tenant"
  DROP COLUMN "dimensionLabel",
  DROP COLUMN "dimensionOptions",
  DROP COLUMN "industry",
  DROP COLUMN "terms",
  DROP COLUMN "tier3At",
  DROP COLUMN "tier5At";

ALTER TABLE "Offer"
  DROP COLUMN "priceFrom",
  DROP COLUMN "recurring";

DELETE FROM "_prisma_migrations" WHERE migration_name = '20261225100000_neutral_model';

COMMIT;
