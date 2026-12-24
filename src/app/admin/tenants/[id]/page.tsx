"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Save,
  Trash2,
  Loader2,
  Plus,
  ExternalLink,
  Layers,
  Users,
  Key,
  Eye,
  EyeOff,
} from "lucide-react";
import { LogoUpload } from "@/components/LogoUpload";
import { FinancingSettings } from "@/components/FinancingSettings";
import { PRICE_NOTE } from "@/config/plans";

interface TenantData {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  mainColor: string;
  secondaryColor: string;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  isActive: boolean;
  healthFieldEnabled: boolean;
  privacyNotice: string | null;
  retentionMonths: number | null;
  plan: string;
  maxDiscountStaff: number | null;
  maxDiscountOwner: number | null;
  isDemo: boolean;
}

interface AdminData {
  id: string;
  username: string;
  tenantId: string | null;
  updateAt: string;
  role: string;
  email: string | null;
  invitedAt: string | null;
  lastLoginAt: string | null;
}

interface PlanOption {
  key: string;
  label: string;
  monthlyPriceCents: number | null;
  limits: { services: number | null; team: number | null; publicCalculator: boolean; webhook: boolean };
}

const planSummary = (p: PlanOption) =>
  [
    p.monthlyPriceCents === null ? "Preis offen" : `${(p.monthlyPriceCents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" })}/Monat (${PRICE_NOTE})`,
    p.limits.services === null ? "Leistungen unbegrenzt" : `bis ${p.limits.services} Leistungen`,
    p.limits.team === null ? "Zugänge unbegrenzt" : `bis ${p.limits.team} Zugänge`,
    p.limits.publicCalculator ? "Online-Rechner" : "ohne Online-Rechner",
    p.limits.webhook ? "Webhook" : "ohne Webhook",
  ].join(" · ");
const limitInput = (v: number | null) => (v === null ? "" : String(v));

export default function TenantDetailPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const tenantId = params.id as string;

  const [tenant, setTenant] = useState<TenantData | null>(null);
  const [admins, setAdmins] = useState<AdminData[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Gespeicherter Slug (Finanzierungs-API), unabhängig von ungespeicherten Eingaben
  const [savedSlug, setSavedSlug] = useState<string | null>(null);

  // Neuer Admin
  const [newAdmin, setNewAdmin] = useState({ username: "", password: "" });
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  // Passwort ändern
  const [editingPasswordId, setEditingPasswordId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login");
    }
  }, [status, router]);

  useEffect(() => {
    if (status === "authenticated" && tenantId) {
      fetchData();
    }
  }, [status, tenantId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [tenantsRes, adminsRes] = await Promise.all([
        fetch("/api/tenants"),
        fetch(`/api/admins?tenantId=${tenantId}`),
        fetch("/api/platform/plans").then(async (r) => r.ok && setPlans(await r.json())),
      ]);

      if (tenantsRes.ok) {
        const tenants = await tenantsRes.json();
        const found = tenants.find(
          (t: TenantData & { _count?: unknown }) => t.id === tenantId
        );
        if (found) {
          setTenant(found);
          setSavedSlug(found.slug);
        } else {
          setError("Mandant nicht gefunden");
        }
      }

      if (adminsRes.ok) {
        const data = await adminsRes.json();
        setAdmins(data);
      }
    } catch (err) {
      console.error("Fehler:", err);
      setError("Fehler beim Laden der Daten");
    }
    setLoading(false);
  };

  const saveTenant = async () => {
    if (!tenant) return;
    setSaving(true);
    setError(null);
    setSuccess(false);

    try {
      const res = await fetch("/api/tenants", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          logoUrl: tenant.logoUrl || null,
          mainColor: tenant.mainColor,
          secondaryColor: tenant.secondaryColor,
          contactEmail: tenant.contactEmail || null,
          contactPhone: tenant.contactPhone || null,
          website: tenant.website || null,
          isActive: tenant.isActive,
          healthFieldEnabled: tenant.healthFieldEnabled,
          privacyNotice: tenant.privacyNotice ?? "",
          retentionMonths: tenant.retentionMonths,
          plan: tenant.plan,
          maxDiscountStaff: tenant.maxDiscountStaff,
          maxDiscountOwner: tenant.maxDiscountOwner,
        }),
      });

      if (res.ok) {
        setSavedSlug(tenant.slug);
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      } else {
        const data = await res.json();
        setError(data.error || "Fehler beim Speichern");
      }
    } catch (err) {
      console.error("Fehler:", err);
      setError("Fehler beim Speichern");
    }
    setSaving(false);
  };

  const deleteTenant = async () => {
    if (!tenant) return;
    const typed = prompt(
      `"${tenant.name}" in den Papierkorb legen?\n\nDer Mandant wird sofort gesperrt und nach 30 Tagen endgültig gelöscht. Zur Bestätigung den Namen eintippen:`
    );
    if (typed === null) return;

    try {
      const res = await fetch(`/api/tenants?id=${tenant.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmName: typed }),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error || "Löschen fehlgeschlagen");
        return;
      }
      router.push("/admin/tenants");
    } catch (err) {
      console.error("Fehler:", err);
    }
  };

  const addAdmin = async () => {
    if (!newAdmin.username || !newAdmin.password) return;
    setCreatingAdmin(true);
    setError(null);

    try {
      const res = await fetch("/api/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newAdmin.username,
          password: newAdmin.password,
          tenantId,
        }),
      });

      if (res.ok) {
        setNewAdmin({ username: "", password: "" });
        const adminsRes = await fetch(`/api/admins?tenantId=${tenantId}`);
        if (adminsRes.ok) setAdmins(await adminsRes.json());
      } else {
        await showApiError(res, "Zugang konnte nicht angelegt werden");
      }
    } catch (err) {
      console.error("Fehler:", err);
      setError("Zugang konnte nicht angelegt werden");
    }
    setCreatingAdmin(false);
  };

  const showApiError = async (res: Response, fallback: string) => {
    const data = await res.json().catch(() => null);
    setError(data?.error || fallback);
  };

  const updateAdminPassword = async (adminId: string) => {
    if (!newPassword) return;
    setError(null);

    try {
      const res = await fetch("/api/admins", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: adminId, password: newPassword }),
      });
      if (!res.ok) {
        await showApiError(res, "Passwort konnte nicht geändert werden");
        return;
      }
      setEditingPasswordId(null);
      setNewPassword("");
    } catch (err) {
      console.error("Fehler:", err);
      setError("Passwort konnte nicht geändert werden");
    }
  };

  const deleteAdmin = async (adminId: string, username: string) => {
    if (!confirm(`Zugang "${username}" wirklich löschen?`)) return;
    setError(null);

    try {
      const res = await fetch(`/api/admins?id=${adminId}`, { method: "DELETE" });
      if (!res.ok) {
        await showApiError(res, "Zugang konnte nicht gelöscht werden");
        return;
      }
      setAdmins(admins.filter((a) => a.id !== adminId));
    } catch (err) {
      console.error("Fehler:", err);
    }
  };

  if (status === "loading" || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (!session || !tenant) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <p className="text-gray-500 dark:text-gray-400">
          {error || "Mandant nicht gefunden"}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <Link
              href="/admin/tenants"
              className="flex items-center gap-1 text-emerald-600 hover:underline"
            >
              <ArrowLeft size={18} />
              Zurück
            </Link>
            <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">
              {tenant.name}
            </h1>
            <div
              className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                tenant.isActive
                  ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                  : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
              }`}
            >
              {tenant.isActive ? "Aktiv" : "Inaktiv"}
            </div>
          </div>
        </div>

        {/* Meldungen */}
        {success && (
          <div className="mb-4 p-3 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-lg text-sm">
            Änderungen gespeichert!
          </div>
        )}
        {error && (
          <div className="mb-4 p-3 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded-lg text-sm">
            {error}
          </div>
        )}

        {/* Sektion 1: Grundeinstellungen */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">
            Grundeinstellungen
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                Name
              </label>
              <input aria-label="Name"
                value={tenant.name}
                onChange={(e) =>
                  setTenant({ ...tenant, name: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                Slug (URL-Pfad)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-gray-400 text-sm">/</span>
                <input aria-label="Slug (URL-Pfad)"
                  value={tenant.slug}
                  onChange={(e) =>
                    setTenant({ ...tenant, slug: e.target.value })
                  }
                  className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg font-mono"
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <label className="text-sm font-medium text-gray-600 dark:text-gray-400">
                Status
              </label>
              <button
                onClick={() =>
                  setTenant({ ...tenant, isActive: !tenant.isActive })
                }
                className={`relative w-12 h-6 rounded-full transition-colors ${
                  tenant.isActive ? "bg-green-500" : "bg-gray-300 dark:bg-gray-600"
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                    tenant.isActive ? "left-6" : "left-0.5"
                  }`}
                />
              </button>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                {tenant.isActive ? "Aktiv" : "Inaktiv"}
              </span>
            </div>
          </div>
        </div>

        {/* Sektion 2: Branding */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">
            Branding
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                Hauptfarbe
              </label>
              <div className="flex items-center gap-2">
                <input aria-label="Hauptfarbe (Farbwähler)"
                  type="color"
                  value={tenant.mainColor}
                  onChange={(e) =>
                    setTenant({ ...tenant, mainColor: e.target.value })
                  }
                  className="w-12 h-10 rounded cursor-pointer border border-gray-300"
                />
                <input aria-label="Hauptfarbe (Hex-Code)"
                  type="text"
                  value={tenant.mainColor}
                  onChange={(e) =>
                    setTenant({ ...tenant, mainColor: e.target.value })
                  }
                  className="w-28 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg font-mono text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                Sekundärfarbe
              </label>
              <div className="flex items-center gap-2">
                <input aria-label="Sekundärfarbe (Farbwähler)"
                  type="color"
                  value={tenant.secondaryColor}
                  onChange={(e) =>
                    setTenant({ ...tenant, secondaryColor: e.target.value })
                  }
                  className="w-12 h-10 rounded cursor-pointer border border-gray-300"
                />
                <input aria-label="Sekundärfarbe (Hex-Code)"
                  type="text"
                  value={tenant.secondaryColor}
                  onChange={(e) =>
                    setTenant({ ...tenant, secondaryColor: e.target.value })
                  }
                  className="w-28 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg font-mono text-sm"
                />
              </div>
            </div>
          </div>

          {/* Live-Vorschau */}
          <div className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 mb-4">
            <div
              className="p-4 flex items-center justify-between"
              style={{ backgroundColor: tenant.mainColor }}
            >
              <span className="text-white font-bold text-lg">
                {tenant.name || "Vorschau"}
              </span>
              <div className="flex gap-2">
                <div
                  className="w-6 h-6 rounded-full border-2 border-white/30"
                  style={{ backgroundColor: tenant.secondaryColor }}
                />
              </div>
            </div>
            <div className="p-4 bg-white dark:bg-gray-900">
              <div className="flex items-center gap-4">
                <button
                  className="px-4 py-2 rounded-lg text-white text-sm"
                  style={{ backgroundColor: tenant.mainColor }}
                >
                  Beispiel Button
                </button>
                <span
                  className="text-sm font-medium"
                  style={{ color: tenant.mainColor }}
                >
                  Link-Farbe
                </span>
                <span
                  className="px-2 py-1 rounded text-xs text-white"
                  style={{ backgroundColor: tenant.secondaryColor }}
                >
                  Akzent
                </span>
              </div>
            </div>
          </div>

          {/* Logo */}
          <div>
            <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
              Logo
            </label>
            <LogoUpload
              value={tenant.logoUrl}
              onChange={(logoUrl) => setTenant({ ...tenant, logoUrl })}
            />
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Änderungen werden mit „Speichern“ übernommen.
            </p>
          </div>
        </div>

        {/* Sektion 3: Kontakt */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">
            Kontaktinformationen
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                E-Mail
              </label>
              <input aria-label="E-Mail"
                type="email"
                value={tenant.contactEmail || ""}
                onChange={(e) =>
                  setTenant({
                    ...tenant,
                    contactEmail: e.target.value || null,
                  })
                }
                placeholder="info@example.com"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                Telefon
              </label>
              <input aria-label="Telefon"
                type="tel"
                value={tenant.contactPhone || ""}
                onChange={(e) =>
                  setTenant({
                    ...tenant,
                    contactPhone: e.target.value || null,
                  })
                }
                placeholder="+49 123 456789"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-600 dark:text-gray-400 mb-1">
                Webseite
              </label>
              <input aria-label="Webseite"
                type="url"
                value={tenant.website || ""}
                onChange={(e) =>
                  setTenant({ ...tenant, website: e.target.value || null })
                }
                placeholder="https://example.com"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
            </div>
          </div>
        </div>

        {/* Datenschutz (mit „Speichern“ übernommen) */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700" data-testid="privacy-settings">
          <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">Datenschutz</h2>
          <div className="space-y-4 text-sm text-gray-800 dark:text-gray-100">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="w-4 h-4 mt-0.5 accent-main-color"
                checked={tenant.healthFieldEnabled}
                onChange={(e) => setTenant({ ...tenant, healthFieldEnabled: e.target.checked })}
              />
              <span>
                Feld für Gesundheitsangaben im Kundenformular anzeigen
                <span className="block text-xs text-gray-500 dark:text-gray-400">
                  Speichern nur mit ausdrücklicher Einwilligung; Zeitpunkt und Textversion werden protokolliert.
                </span>
              </span>
            </label>
            <label className="block">
              <span className="block font-medium text-gray-600 dark:text-gray-400 mb-1">
                Löschfrist in Monaten (leer = keine automatische Löschung)
              </span>
              <input
                type="number"
                min={1}
                max={120}
                value={tenant.retentionMonths ?? ""}
                onChange={(e) =>
                  setTenant({ ...tenant, retentionMonths: e.target.value ? parseInt(e.target.value, 10) : null })
                }
                className="w-32 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                Kunden, deren Daten so lange nicht geändert wurden, werden endgültig gelöscht.
              </span>
            </label>
            <label className="block">
              <span className="block font-medium text-gray-600 dark:text-gray-400 mb-1">
                Datenschutzhinweis für Kunden (öffentlich unter /{tenant.slug}/datenschutz)
              </span>
              <textarea
                rows={6}
                value={tenant.privacyNotice ?? ""}
                onChange={(e) => setTenant({ ...tenant, privacyNotice: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
            </label>
          </div>
        </div>

        {/* Tarif & Höchstrabatte (mit "Speichern" oben) */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700 space-y-4 text-sm">
          <h2 className="font-semibold text-lg text-gray-800 dark:text-gray-100">Tarif &amp; Höchstrabatte</h2>
          <label className="block">
            <span className="block font-medium text-gray-600 dark:text-gray-400 mb-1">Tarif</span>
            <select
              value={tenant.plan}
              onChange={(e) => setTenant({ ...tenant, plan: e.target.value })}
              className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
            >
              {plans.map((p) => (
                <option key={p.key} value={p.key}>{p.label}</option>
              ))}
            </select>
            {plans.find((p) => p.key === tenant.plan) && (
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">{planSummary(plans.find((p) => p.key === tenant.plan)!)}</span>
            )}
            {tenant.isDemo && <span className="block text-xs text-blue-700 dark:text-blue-300 mt-1">Demo-Mandant: keine Tarif-Limits.</span>}
          </label>
          <div className="flex flex-wrap gap-4">
            {(["maxDiscountOwner", "maxDiscountStaff"] as const).map((key) => (
              <label key={key} className="block">
                <span className="block font-medium text-gray-600 dark:text-gray-400 mb-1">
                  Höchstrabatt {key === "maxDiscountOwner" ? "Inhaber" : "Mitarbeiter"} (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  placeholder="ohne Grenze"
                  value={limitInput(tenant[key])}
                  onChange={(e) => setTenant({ ...tenant, [key]: e.target.value === "" ? null : Number(e.target.value) })}
                  className="w-36 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Finanzierung (eigene Speicherung) */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-lg mb-1 text-gray-800 dark:text-gray-100">Finanzierung</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
            Standard aus. Raten erscheinen nur, wenn alle Angaben vollständig sind. Eigener Speichern-Knopf.
          </p>
          {savedSlug && <FinancingSettings key={savedSlug} slug={savedSlug} />}
        </div>

        {/* Sektion 4: Zugänge */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">
            <Key size={18} className="inline mr-2" />
            Zugänge ({admins.length})
          </h2>

          {/* Admin-Liste */}
          {admins.length > 0 ? (
            <div className="space-y-3 mb-4">
              {admins.map((admin) => (
                <div
                  key={admin.id}
                  className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg"
                >
                  <div>
                    <span className="font-medium text-gray-800 dark:text-gray-100">
                      {admin.username}
                    </span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      {admin.role === "staff" ? "Mitarbeiter" : "Inhaber"}
                      {admin.invitedAt ? " · Einladung offen" : admin.lastLoginAt ? ` · zuletzt ${new Date(admin.lastLoginAt).toLocaleDateString("de-DE")}` : ""}
                      {admin.email && admin.email !== admin.username ? ` · ${admin.email}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {editingPasswordId === admin.id ? (
                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <input aria-label="Neues Passwort"
                            type={showPassword[admin.id] ? "text" : "password"}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Neues Passwort"
                            className="w-40 px-3 py-1.5 pr-8 border border-gray-300 dark:border-gray-600 dark:bg-gray-600 dark:text-white rounded text-sm"
                          />
                          <button
                            onClick={() =>
                              setShowPassword({
                                ...showPassword,
                                [admin.id]: !showPassword[admin.id],
                              })
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400"
                          >
                            {showPassword[admin.id] ? (
                              <EyeOff size={14} />
                            ) : (
                              <Eye size={14} />
                            )}
                          </button>
                        </div>
                        <button
                          onClick={() => updateAdminPassword(admin.id)}
                          disabled={!newPassword}
                          className="px-3 py-1.5 bg-emerald-600 text-white rounded text-sm hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Speichern
                        </button>
                        <button
                          onClick={() => {
                            setEditingPasswordId(null);
                            setNewPassword("");
                          }}
                          className="px-3 py-1.5 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-600 rounded text-sm"
                        >
                          Abbrechen
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          onClick={() => setEditingPasswordId(admin.id)}
                          className="px-3 py-1.5 text-sm text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded"
                        >
                          Passwort ändern
                        </button>
                        <button
                          onClick={() =>
                            deleteAdmin(admin.id, admin.username)
                          }
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                          title="Löschen"
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400 mb-4">
              Keine Zugänge vorhanden.
            </p>
          )}

          <p className="text-sm mb-3">
            Einladen per E-Mail, Rollen und Höchstrabatt für Mitarbeiter:{" "}
            <Link href={`/${savedSlug ?? tenant.slug}/admin/team`} className="text-emerald-700 dark:text-emerald-400 underline">
              Team-Verwaltung des Mandanten
            </Link>
          </p>

          {/* Neuen Zugang hinzufügen (Inhaber mit Passwort) */}
          <div className="flex items-center gap-2 pt-3 border-t border-gray-200 dark:border-gray-700">
            <input aria-label="Benutzername"
              placeholder="Benutzername"
              value={newAdmin.username}
              onChange={(e) =>
                setNewAdmin({ ...newAdmin, username: e.target.value })
              }
              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg text-sm"
            />
            <input aria-label="Passwort"
              type="password"
              placeholder="Passwort"
              value={newAdmin.password}
              onChange={(e) =>
                setNewAdmin({ ...newAdmin, password: e.target.value })
              }
              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg text-sm"
            />
            <button
              onClick={addAdmin}
              disabled={
                !newAdmin.username || !newAdmin.password || creatingAdmin
              }
              className="flex items-center gap-1 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {creatingAdmin ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Plus size={14} />
              )}
              Hinzufügen
            </button>
          </div>
        </div>

        {/* Sektion 5: Schnelllinks */}
        <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
          <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">
            Schnelllinks
          </h2>
          <div className="flex flex-wrap gap-3">
            <Link
              href={`/${tenant.slug}/admin/services`}
              className="flex items-center gap-2 px-4 py-2 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/30 text-sm"
            >
              <Layers size={16} />
              Services verwalten
            </Link>
            <Link
              href={`/${savedSlug ?? tenant.slug}/admin/customers`}
              className="flex items-center gap-2 px-4 py-2 bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 rounded-lg hover:bg-purple-100 dark:hover:bg-purple-900/30 text-sm"
            >
              <Users size={16} />
              Kunden ansehen
            </Link>
            <a
              href={`/${tenant.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2 bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 text-sm"
            >
              <ExternalLink size={16} />
              Preisrechner öffnen
            </a>
          </div>
        </div>

        {/* Footer Aktionen */}
        <div className="flex items-center justify-between">
          <button
            onClick={deleteTenant}
            className="flex items-center gap-2 px-4 py-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
          >
            <Trash2 size={16} />
            Mandant löschen
          </button>

          <div className="flex items-center gap-3">
            <Link
              href="/admin/tenants"
              className="px-4 py-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
            >
              Abbrechen
            </Link>
            <button
              onClick={saveTenant}
              disabled={saving}
              className="flex items-center gap-2 px-6 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}
              Speichern
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
