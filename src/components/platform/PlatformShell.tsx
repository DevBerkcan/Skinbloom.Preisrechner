import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/** Rahmen der Superadmin-Unterseiten */
export function PlatformShell({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/admin/tenants" className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline">
            <ArrowLeft size={18} aria-hidden /> Mandanten
          </Link>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">{title}</h1>
          {actions && <div className="ml-auto">{actions}</div>}
        </div>
        {children}
      </div>
    </main>
  );
}
