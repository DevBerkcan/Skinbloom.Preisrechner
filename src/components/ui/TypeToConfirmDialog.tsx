"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Bestätigung durch Eintippen eines Namens (z. B. Mandant löschen). */
export function TypeToConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  expected,
  confirmLabel = "Löschen",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  expected: string;
  confirmLabel?: string;
  onConfirm: (typed: string) => Promise<string | null>;
}) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setTyped("");
      setError(null);
    }
  }, [open]);
  const matches = typed.trim() === expected.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <div className="flex items-center gap-4 mb-1">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400">
              <AlertTriangle size={20} />
            </div>
            <DialogTitle className="text-gray-800 dark:text-gray-100">{title}</DialogTitle>
          </div>
          <DialogDescription className="text-gray-500 dark:text-gray-400">{description}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!matches) return;
            setBusy(true);
            const err = await onConfirm(typed);
            setBusy(false);
            if (err) setError(err);
            else onOpenChange(false);
          }}
          className="space-y-3"
        >
          <label className="block text-sm">
            Zur Bestätigung <strong className="select-all">{expected}</strong> eintippen:
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              aria-label="Name zur Bestätigung"
              className="mt-1 w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg"
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => onOpenChange(false)} className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200">
              <X size={16} /> Abbrechen
            </button>
            <button type="submit" disabled={!matches || busy} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50">
              <Trash2 size={16} /> {confirmLabel}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
