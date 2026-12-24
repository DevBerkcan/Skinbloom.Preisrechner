"use client";
/* eslint-disable @next/next/no-img-element -- Vorschau einer data:-URL */

import { useRef, useState } from "react";
import { ImageUp, Loader2, Trash2 } from "lucide-react";

const MAX_SVG_BYTES = 200 * 1024;
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_WIDTH = 800;
const MAX_HEIGHT = 400;

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Verkleinert Rasterbilder auf max. 800×400 und speichert sie als PNG (Transparenz bleibt erhalten). */
async function toLogoDataUrl(file: File): Promise<string> {
  if (file.type === "image/svg+xml") {
    if (file.size > MAX_SVG_BYTES) throw new Error("SVG ist zu groß (max. 200 KB).");
    return readAsDataUrl(file);
  }
  const src = await readAsDataUrl(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Bild konnte nicht gelesen werden."));
    img.src = src;
  });
  const scale = Math.min(1, MAX_WIDTH / img.naturalWidth, MAX_HEIGHT / img.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

export function LogoUpload({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Bitte eine Bilddatei wählen (PNG, JPG, SVG oder WebP).");
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setError("Datei ist zu groß (max. 5 MB).");
      return;
    }
    setBusy(true);
    try {
      onChange(await toLogoDataUrl(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Logo konnte nicht verarbeitet werden.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div>
      <div className="flex items-center gap-4">
        {/* Vorschau auf hellem und dunklem Grund, damit man die Lesbarkeit in beiden Modi sieht */}
        <div className="flex rounded-lg overflow-hidden border border-gray-200 dark:border-gray-600">
          {["bg-white", "bg-gray-900"].map((bg) => (
            <div key={bg} className={`${bg} w-28 h-16 flex items-center justify-center p-2`}>
              {value ? (
                <img src={value} alt="Logo-Vorschau" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-xs text-gray-400">Kein Logo</span>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <ImageUp size={16} />}
            {value ? "Logo ersetzen" : "Logo hochladen"}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="flex items-center gap-2 px-3 py-1.5 text-sm rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30"
            >
              <Trash2 size={16} />
              Entfernen
            </button>
          )}
        </div>
      </div>
      <input
        aria-label="Logo-Datei auswählen"
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,image/webp"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        PNG, JPG, SVG oder WebP. Am besten mit transparentem Hintergrund.
      </p>
      {error && <p className="mt-1 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
