"use client";

import { createContext, useContext } from "react";
import type { TenantConfig } from "./homepage";

const TenantContext = createContext<TenantConfig | undefined>(undefined);

/** Stellt den aktuellen Mandanten tief verschachtelten Komponenten bereit (PDF, E-Mail). */
export const TenantProvider = TenantContext.Provider;

export function useTenant(): TenantConfig | undefined {
  return useContext(TenantContext);
}
