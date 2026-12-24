import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

export const metadata: Metadata = { title: "Seite nicht gefunden" };

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
      <div className="max-w-md text-center">
        <BrandLogo className="h-12 w-auto mx-auto mb-8" />
        <p className="text-sm font-semibold text-main-color">404</p>
        <h1 className="mt-2 text-2xl font-bold text-gray-900 dark:text-gray-100">Seite nicht gefunden</h1>
        <p className="mt-3 text-gray-600 dark:text-gray-400">
          Diese Adresse gibt es nicht oder nicht mehr. Bitte den Link prüfen.
        </p>
        <Link
          href="/"
          className="inline-block mt-6 px-4 py-2 rounded-lg bg-main-color text-white font-medium hover:opacity-90"
        >
          Zur Startseite
        </Link>
      </div>
    </main>
  );
}
