"use client";

import { useState } from "react";

interface TenantLogoProps {
  name: string;
  logoUrl: string | null | undefined;
}

/**
 * Logo des Mandanten. Ohne eigenes Logo (oder wenn es nicht lädt) erscheint
 * der Mandantenname als Schriftzug in der Hauptfarbe – nie das Logo eines anderen.
 */
export function TenantLogo({ name, logoUrl }: TenantLogoProps) {
  const [broken, setBroken] = useState(false);

  if (!logoUrl || broken) {
    return (
      <span
        data-testid="tenant-wordmark"
        className="block max-w-[45vw] sm:max-w-md py-2 text-lg sm:text-2xl md:text-3xl font-bold leading-tight tracking-tight break-words line-clamp-2 text-main-color"
        title={name}
      >
        {name}
      </span>
    );
  }

  return (
    // Helle Fläche im Darkmode, damit dunkle Mandanten-Logos sichtbar bleiben
    <div className="flex items-center dark:bg-white/95 dark:rounded-xl dark:px-3 dark:py-1">
      {/* eslint-disable-next-line @next/next/no-img-element -- Logos sind data:- oder beliebige https-URLs */}
      <img
        src={logoUrl}
        alt={name}
        className="object-contain h-20 md:h-24 w-auto max-w-[50vw]"
        onError={() => setBroken(true)}
      />
    </div>
  );
}
