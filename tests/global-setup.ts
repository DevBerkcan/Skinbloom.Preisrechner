import { execSync } from "child_process";

/** Erlaubt nur lokale bzw. CI-Datenbanken, deren Name "test" enthält. */
function assertSafeTestDatabase(url: string | undefined): string {
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL fehlt. Beispiel: postgresql://postgres:test@localhost:55432/gentlecalc_test"
    );
  }
  const { hostname, pathname } = new URL(url);
  const localHost = ["localhost", "127.0.0.1", "postgres"].includes(hostname);
  if (!localHost || !pathname.toLowerCase().includes("test")) {
    throw new Error(
      `TEST_DATABASE_URL zeigt nicht auf eine lokale Test-Datenbank (${hostname}${pathname}). Abbruch.`
    );
  }
  return url;
}

export default function setup() {
  const url = assertSafeTestDatabase(process.env.TEST_DATABASE_URL);
  // Schema per Migrationen aufbauen – so werden die Migrationen gleich mitgetestet.
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}
