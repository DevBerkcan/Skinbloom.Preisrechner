"use client";

import { useState, useEffect, useCallback } from "react";

type StorageKind = "local" | "session";

/** Schlüssel-Endungen mit personenbezogenen Inhalten: nur in sessionStorage, nie dauerhaft. */
export const SESSION_ONLY_SUFFIXES = ["-sessionNotes", "-comparisons"] as const;

const storageFor = (kind: StorageKind) => (kind === "session" ? window.sessionStorage : window.localStorage);

function useBrowserStorage<T>(
  key: string,
  initialValue: T,
  kind: StorageKind
): [T, (value: T | ((val: T) => T)) => void, boolean] {
  const [isLoaded, setIsLoaded] = useState(false);
  const [storedValue, setStoredValue] = useState<T>(initialValue);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (kind === "session") {
        // Alte, dauerhaft gespeicherte Stände entfernen (früher im localStorage)
        window.localStorage.removeItem(key);
      }
      const item = storageFor(kind).getItem(key);
      if (item) setStoredValue(JSON.parse(item));
    } catch (error) {
      console.warn(`Error reading storage key "${key}":`, error);
    }
    setIsLoaded(true);
  }, [key, kind]);

  const setValue = useCallback(
    (value: T | ((val: T) => T)) => {
      try {
        const valueToStore = value instanceof Function ? value(storedValue) : value;
        setStoredValue(valueToStore);
        if (typeof window !== "undefined") {
          storageFor(kind).setItem(key, JSON.stringify(valueToStore));
        }
      } catch (error) {
        console.warn(`Error setting storage key "${key}":`, error);
      }
    },
    [key, kind, storedValue]
  );

  return [storedValue, setValue, isLoaded];
}

/** Dauerhaft (localStorage) – nur für Daten ohne Personenbezug (Auswahl, Geschlecht, Rabatt). */
export function useLocalStorage<T>(key: string, initialValue: T) {
  return useBrowserStorage(key, initialValue, "local");
}

/** Nur für die Dauer des Browser-Tabs (sessionStorage) – für Notizen und Vergleiche. */
export function useSessionStorage<T>(key: string, initialValue: T) {
  return useBrowserStorage(key, initialValue, "session");
}

/** Beim Abmelden: alle sitzungsbezogenen Daten und Altlasten im localStorage löschen. */
export function clearPersonalBrowserData() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.clear();
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && SESSION_ONLY_SUFFIXES.some((s) => key.endsWith(s))) window.localStorage.removeItem(key);
    }
  } catch {
    // Speicher nicht verfügbar (z. B. privater Modus) – nichts zu tun
  }
}
