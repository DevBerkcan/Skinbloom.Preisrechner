"use client";

import Link from "next/link";
import React from "react";
import { useSession } from "next-auth/react";
import ChangePassword from "./changePassword";
import SignoutButton from "./SignoutButton";
import { Users, Building2, Settings, Inbox, UserCog, BarChart3, Wand2 } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { TenantConfig } from "./homepage";
import { TenantLogo } from "./TenantLogo";
import { BrandLogo } from "./BrandLogo";

interface NavbarProps {
  tenant?: TenantConfig;
}

const Navbar = ({ tenant }: NavbarProps) => {
  const adminPath = tenant ? `/${tenant.slug}/admin/customers` : "/admin/tenants";
  const { data: session } = useSession();
  const isSuperAdmin = (session as { isSuperAdmin?: boolean } | null)?.isSuperAdmin === true;
  // Mitarbeiter sehen keine Preis- und Team-Verwaltung (der Server prüft das ohnehin)
  const isOwner = tenant?.viewer ? tenant.viewer.role !== "staff" : true;
  const linkClass =
    "flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-main-color text-sm text-main-color hover:bg-main-color/10 transition-colors";

  return (
    <div className="w-full bg-background shadow-sm dark:border-b dark:border-border">
      <div className="mx-auto flex items-center justify-between max-w-7xl px-4 md:px-6 lg:px-8 py-2">
        {/* Logo: eigenes Logo, sonst Name als Schriftzug; ohne Mandant das Gentle-Calc-Logo */}
        {tenant ? <TenantLogo name={tenant.name} logoUrl={tenant.logoUrl} /> : <BrandLogo />}

        {/* Action Buttons Section - Always horizontal */}
        <div className="flex flex-row items-center gap-2">
          <ThemeToggle />
          {isSuperAdmin && (
            <Link
              href="/admin/tenants"
              aria-label="Mandanten"
              title="Mandanten"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-main-color text-sm text-main-color hover:bg-main-color/10 transition-colors"
            >
              <Building2 size={16} />
              <span className="hidden sm:inline">Mandanten</span>
            </Link>
          )}
          <Link
            href={adminPath}
            aria-label="Kunden"
            title="Kunden"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-main-color text-sm text-main-color hover:bg-main-color/10 transition-colors"
          >
            <Users size={16} />
            <span className="hidden sm:inline">Kunden</span>
          </Link>
          {tenant && (
            <Link
              href={`/${tenant.slug}/admin/leads`}
              aria-label="Anfragen"
              title="Anfragen"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-main-color text-sm text-main-color hover:bg-main-color/10 transition-colors"
            >
              <Inbox size={16} />
              <span className="hidden sm:inline">Anfragen</span>
            </Link>
          )}
          {tenant && isOwner && (
            <Link href={`/${tenant.slug}/admin/services`} aria-label="Services" title="Services" className={linkClass}>
              <Settings size={16} />
              <span className="hidden sm:inline">Services</span>
            </Link>
          )}
          {tenant && isOwner && (
            <Link href={`/${tenant.slug}/admin/team`} aria-label="Team" title="Team" className={linkClass}>
              <UserCog size={16} />
              <span className="hidden lg:inline">Team</span>
            </Link>
          )}
          {tenant && isOwner && (
            <Link href={`/${tenant.slug}/admin/metrics`} aria-label="Kennzahlen" title="Kennzahlen" className={linkClass}>
              <BarChart3 size={16} />
              <span className="hidden lg:inline">Kennzahlen</span>
            </Link>
          )}
          {tenant && isOwner && tenant.setupPending && (
            <Link href={`/${tenant.slug}/admin/setup`} aria-label="Einrichtung" title="Einrichtung fortsetzen" className={`${linkClass} bg-main-color/10`}>
              <Wand2 size={16} />
              <span className="hidden lg:inline">Einrichtung</span>
            </Link>
          )}
          <ChangePassword />
          <SignoutButton />
        </div>
      </div>
    </div>
  );
};

export default Navbar;
