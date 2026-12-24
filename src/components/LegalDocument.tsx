import Link from "next/link";
import { BrandLogo } from "./BrandLogo";

/** Öffentliche Textseite (Impressum, Datenschutz) – ohne Login erreichbar. */
export function LegalDocument({
  title,
  content,
  owner,
}: {
  title: string;
  content: string | null;
  /** Wessen Text das ist (z. B. Name des Mandanten); ohne Angabe: Plattform */
  owner?: string;
}) {
  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900 px-4 py-10">
      <article className="max-w-3xl mx-auto bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-6 md:p-10">
        {!owner && <BrandLogo className="h-10 w-auto mb-6" />}
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-1">{title}</h1>
        {owner && <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{owner}</p>}
        {content ? (
          <div className="mt-4 whitespace-pre-line text-gray-800 dark:text-gray-200 leading-relaxed break-words">{content}</div>
        ) : (
          <p className="mt-4 text-gray-600 dark:text-gray-400">Dieser Text wird gerade überarbeitet und in Kürze ergänzt.</p>
        )}
        <nav className="mt-10 pt-4 border-t border-gray-200 dark:border-gray-700 text-sm text-gray-500 dark:text-gray-400 flex gap-4">
          <Link href="/impressum" className="hover:underline">Impressum</Link>
          <Link href="/datenschutz" className="hover:underline">Datenschutz</Link>
          <Link href="/login" className="hover:underline ml-auto">Anmelden</Link>
        </nav>
      </article>
    </main>
  );
}
