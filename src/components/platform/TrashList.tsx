"use client";

import { useEffect, useState } from "react";
import { Loader2, RotateCcw, Trash2 } from "lucide-react";
import { TypeToConfirmDialog } from "@/components/ui/TypeToConfirmDialog";

interface TrashedTenant {
  id: string;
  name: string;
  slug: string;
  deletedAt: string;
  purgeAfter: string;
  isDemo: boolean;
  _count: { customers: number; services: number; admins: number };
}

const date = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { dateStyle: "medium" });

export default function TrashList() {
  const [items, setItems] = useState<TrashedTenant[] | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [purge, setPurge] = useState<TrashedTenant | null>(null);

  const load = async () => {
    const res = await fetch("/api/platform/trash");
    setItems(res.ok ? await res.json() : []);
  };
  useEffect(() => {
    load();
  }, []);

  const act = async (json: Record<string, unknown>) => {
    const res = await fetch("/api/platform/trash", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return body.error || "Aktion fehlgeschlagen";
    await load();
    return null;
  };

  if (!items) return <Loader2 className="animate-spin" aria-label="Lädt" />;
  return (
    <div className="space-y-3">
      <div aria-live="polite">{message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-300" : "text-red-700"}>{message.text}</p>}</div>
      {items.length === 0 ? (
        <p className="text-gray-600 dark:text-gray-400">Der Papierkorb ist leer.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/50 text-left">
              <tr>
                <th className="px-4 py-2">Mandant</th>
                <th className="px-4 py-2">Gelöscht am</th>
                <th className="px-4 py-2">Endgültig ab</th>
                <th className="px-4 py-2 text-right">Kunden / Leistungen / Zugänge</th>
                <th className="px-4 py-2"><span className="sr-only">Aktionen</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id} className="border-t border-gray-100 dark:border-gray-700" data-testid={`trash-${t.slug}`}>
                  <td className="px-4 py-2">
                    <span className="font-medium">{t.name}</span> <code className="text-xs text-gray-500">/{t.slug}</code>
                  </td>
                  <td className="px-4 py-2">{date(t.deletedAt)}</td>
                  <td className="px-4 py-2">{date(t.purgeAfter)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {t._count.customers} / {t._count.services} / {t._count.admins}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const err = await act({ id: t.id, action: "restore" });
                          setMessage(err ? { ok: false, text: err } : { ok: true, text: `${t.name} wiederhergestellt.` });
                        }}
                        className="flex items-center gap-1 rounded-lg border border-emerald-600 px-3 py-1.5 text-emerald-700 dark:text-emerald-400"
                      >
                        <RotateCcw size={14} aria-hidden /> Wiederherstellen
                      </button>
                      <button type="button" onClick={() => setPurge(t)} className="flex items-center gap-1 rounded-lg border border-red-400 px-3 py-1.5 text-red-700 dark:text-red-300">
                        <Trash2 size={14} aria-hidden /> Endgültig löschen
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TypeToConfirmDialog
        open={purge !== null}
        onOpenChange={(open) => !open && setPurge(null)}
        title="Endgültig löschen"
        description={`"${purge?.name ?? ""}" wird sofort mit allen Leistungen, Kunden, Angeboten, Anfragen und Zugängen gelöscht. Das lässt sich nicht rückgängig machen.`}
        expected={purge?.name ?? ""}
        confirmLabel="Endgültig löschen"
        onConfirm={async (typed) => {
          const err = await act({ id: purge!.id, action: "purge", confirmName: typed });
          if (!err) setMessage({ ok: true, text: "Endgültig gelöscht." });
          return err;
        }}
      />
    </div>
  );
}
