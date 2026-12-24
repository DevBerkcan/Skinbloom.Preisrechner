/**
 * Notfall: Zwei-Faktor-Anmeldung eines Superadmins zurücksetzen (z. B. Telefon und Wiederherstellungscodes verloren
 * und kein anderer Superadmin verfügbar). Danach richtet der Zugang die 2FA beim nächsten Login neu ein.
 *
 *   DATABASE_URL=… npx tsx scripts/reset-2fa.ts <benutzername>
 *
 * Bewusst nur über direkten Datenbankzugriff möglich – nicht über die Weboberfläche.
 */
import { PrismaClient } from "@prisma/client";

async function main() {
  const username = process.argv[2];
  if (!username) {
    console.error("Aufruf: npx tsx scripts/reset-2fa.ts <benutzername>");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const admin = await prisma.admin.findFirst({ where: { username, tenantId: null } });
    if (!admin) {
      console.error(`Kein Superadmin "${username}" gefunden.`);
      process.exit(1);
    }
    await prisma.admin.update({
      where: { id: admin.id },
      data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [], sessionVersion: { increment: 1 } },
    });
    console.log(`2FA für "${username}" zurückgesetzt. Alle Sitzungen dieses Zugangs sind beendet.`);
  } finally {
    await prisma.$disconnect();
  }
}

main();
