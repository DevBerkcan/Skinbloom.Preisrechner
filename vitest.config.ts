import { defineConfig } from "vitest/config";
import path from "path";

/**
 * Tests laufen gegen eine eigene, leere Test-Datenbank (TEST_DATABASE_URL),
 * niemals gegen Produktion – das prüft tests/global-setup.ts vor dem Start.
 */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    globalSetup: ["tests/global-setup.ts"],
    // Alle Tests teilen sich eine Datenbank → nacheinander ausführen.
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      NEXTAUTH_SECRET: "test-secret",
      RESEND_API_KEY: "test-key",
      MASTER_PASSWORD: "",
    },
  },
});
