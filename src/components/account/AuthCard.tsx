import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

/** Rahmen für Login-nahe Seiten (Passwort vergessen, Passwort setzen). */
export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          <BrandLogo className="h-16 w-auto" />
        </div>
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-sm p-6">
          <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">{title}</h1>
          {children}
        </div>
        <nav className="mt-6 flex justify-center gap-4 text-xs text-gray-500 dark:text-gray-400">
          <Link href="/login" className="hover:underline">Anmelden</Link>
          <Link href="/impressum" className="hover:underline">Impressum</Link>
          <Link href="/datenschutz" className="hover:underline">Datenschutz</Link>
        </nav>
      </div>
    </main>
  );
}
