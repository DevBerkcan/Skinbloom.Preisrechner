"use client";

import { createContext, useContext } from "react";
import type { TenantConfig } from "./homepage";
import { DEFAULT_VOCABULARY, type Vocabulary } from "@/lib/terms";

const TenantContext = createContext<TenantConfig | undefined>(undefined);

/** Stellt den aktuellen Mandanten tief verschachtelten Komponenten bereit (PDF, E-Mail). */
export const TenantProvider = TenantContext.Provider;

export function useTenant(): TenantConfig | undefined {
  return useContext(TenantContext);
}

/** Begriffe, Dimension und Staffelgrenzen des Mandanten (ohne Mandant: bisherige Beauty-Begriffe). */
export function useVocabulary(): Vocabulary {
  return useContext(TenantContext)?.vocabulary ?? DEFAULT_VOCABULARY;
}
