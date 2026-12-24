-- Rückweg für 20261226100000_platform (manuell ausführen, z. B. psql -f down.sql).
--
-- ACHTUNG: Danach sind verloren:
--   * Rollen (alle Mandanten-Admins haben wieder volle Rechte), E-Mail-Adressen der Zugänge,
--     letzte Anmeldung, offene Einladungen und Reset-Links
--   * Zwei-Faktor-Einrichtung der Superadmins (Geheimnisse und Wiederherstellungscodes)
--   * Papierkorb-Status: Mandanten im Papierkorb bleiben deaktiviert (isActive = false), aber
--     ohne Löschtermin – vorher prüfen:  SELECT slug, "deletedAt" FROM "Tenant" WHERE "deletedAt" IS NOT NULL;
--   * Demo-Kennzeichen, Tarif, Höchstrabatte und Status des Einrichtungsassistenten
-- Mandanten, Leistungen, Preise, Kunden, Angebote und Anfragen bleiben erhalten.

BEGIN;

ALTER TABLE "AuthToken" DROP CONSTRAINT "AuthToken_adminId_fkey";
DROP TABLE "AuthToken";
DROP INDEX "Admin_email_key";

ALTER TABLE "Admin" DROP COLUMN "email",
DROP COLUMN "invitedAt",
DROP COLUMN "lastLoginAt",
DROP COLUMN "recoveryCodes",
DROP COLUMN "role",
DROP COLUMN "sessionVersion",
DROP COLUMN "totpEnabledAt",
DROP COLUMN "totpLastStep",
DROP COLUMN "totpSecret";

ALTER TABLE "Tenant" DROP COLUMN "activeBeforeDelete",
DROP COLUMN "deletedAt",
DROP COLUMN "isDemo",
DROP COLUMN "maxDiscountOwner",
DROP COLUMN "maxDiscountStaff",
DROP COLUMN "plan",
DROP COLUMN "purgeAfter",
DROP COLUMN "setupCompletedAt";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261226100000_platform';

COMMIT;
