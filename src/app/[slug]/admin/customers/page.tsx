"use client";

import { formatEuro } from "@/lib/format";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useParams } from "next/navigation";
import {
  Search,
  Trash2,
  Phone,
  Mail,
  Calendar,
  ArrowLeft,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Loader2,
  Download,
  History,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DEFAULT_VOCABULARY, type Vocabulary } from "@/lib/terms";

/** Bisherige Beschriftung für Beauty, sonst der Wert selbst */
const PLURAL: Record<string, string> = { Frau: "Frauen", Mann: "Männer" };
const DIM_COLORS = [
  ["text-pink-600", "bg-pink-500"],
  ["text-blue-600", "bg-blue-500"],
  ["text-amber-600", "bg-amber-500"],
  ["text-violet-600", "bg-violet-500"],
  ["text-teal-600", "bg-teal-500"],
];

interface Customer {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  gender: string;
  notes: string | null;
  selectedAreas: { name: string; price: number }[] | null;
  totalPrice: number | null;
  createdAt: string;
  updatedAt: string;
  /** Gesetzt, wenn Gesundheitsangaben mit Einwilligung gespeichert sind */
  healthConsentAt: string | null;
}

interface AuditEntry {
  createdAt: string;
  action: string;
  admin: string;
}

const ACTION_LABELS: Record<string, string> = {
  "customer.create": "angelegt",
  "customer.view": "Details angesehen",
  "customer.update": "geändert",
  "customer.export": "exportiert",
  "customer.delete": "gelöscht",
  "customer.purge": "durch Löschfrist gelöscht",
  "customer.health-consent-withdrawn": "Einwilligung widerrufen",
};

/** Gesundheitsangaben, Protokoll und Export eines Kunden (lädt erst auf Klick – jeder Abruf wird protokolliert). */
function CustomerPrivacyPanel({ customer, onChanged }: { customer: Customer; onChanged: (c: Partial<Customer>) => void }) {
  const [health, setHealth] = useState<{ text: string | null; version: string | null } | null>(null);
  const [log, setLog] = useState<AuditEntry[] | null>(null);
  const [busy, setBusy] = useState(false);

  const showHealth = async () => {
    const res = await fetch(`/api/customers/${customer.id}`);
    if (res.ok) {
      const c = await res.json();
      setHealth({ text: c.healthInfo, version: c.healthConsentVersion });
    }
  };
  const showLog = async () => {
    const res = await fetch(`/api/customers/${customer.id}/audit`);
    if (res.ok) setLog(await res.json());
  };
  const withdraw = async () => {
    if (!confirm("Einwilligung widerrufen? Die Gesundheitsangaben werden dabei endgültig gelöscht.")) return;
    setBusy(true);
    const res = await fetch(`/api/customers/${customer.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ healthConsent: false }),
    });
    if (res.ok) {
      setHealth(null);
      onChanged({ healthConsentAt: null });
    }
    setBusy(false);
  };

  return (
    <div className="mt-4 space-y-3 text-sm" onClick={(e) => e.stopPropagation()}>
      {customer.healthConsentAt && (
        <div className="bg-white dark:bg-gray-800 p-3 rounded-lg border border-amber-300 dark:border-amber-700">
          <p className="font-medium text-gray-700 dark:text-gray-200 flex items-center gap-2">
            <ShieldAlert size={16} className="text-amber-600" />
            Gesundheitsangaben – Einwilligung vom {new Date(customer.healthConsentAt).toLocaleDateString("de-DE")}
          </p>
          {health ? (
            <>
              <p className="mt-2 whitespace-pre-line text-gray-800 dark:text-gray-100">{health.text}</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Textversion der Einwilligung: {health.version}</p>
            </>
          ) : (
            <button onClick={showHealth} className="mt-2 text-main-color underline">
              Anzeigen (wird protokolliert)
            </button>
          )}
          <button onClick={withdraw} disabled={busy} className="block mt-2 text-red-600 dark:text-red-400 underline disabled:opacity-50">
            Einwilligung widerrufen und Angaben löschen
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <a
          href={`/api/customers/${customer.id}/export`}
          className="flex items-center gap-2 px-3 py-2 border border-main-color text-main-color rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
        >
          <Download size={16} />
          Daten exportieren
        </a>
        <button
          onClick={log ? () => setLog(null) : showLog}
          className="flex items-center gap-2 px-3 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
        >
          <History size={16} />
          Zugriffsprotokoll
        </button>
      </div>
      {log && (
        <ul className="bg-white dark:bg-gray-800 p-3 rounded-lg border border-gray-200 dark:border-gray-700 space-y-1 max-h-60 overflow-y-auto" data-testid="audit-log">
          {log.length === 0 && <li className="text-gray-500">Keine Einträge.</li>}
          {log.map((e, i) => (
            <li key={i} className="flex justify-between gap-4 text-gray-700 dark:text-gray-200">
              <span>{ACTION_LABELS[e.action] ?? e.action} · {e.admin}</span>
              <span className="text-gray-500 dark:text-gray-400 shrink-0">{new Date(e.createdAt).toLocaleString("de-DE")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CustomersAdminPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const slug = params.slug as string;
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [vocab, setVocab] = useState<Vocabulary>(DEFAULT_VOCABULARY);
  useEffect(() => {
    fetch(`/api/tenants/${slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.tenant?.vocabulary && setVocab(d.tenant.vocabulary))
      .catch(() => {});
  }, [slug]);
  const dimOptions = vocab.dimension?.options ?? [];
  const colorOf = (g: string) => DIM_COLORS[Math.max(0, dimOptions.indexOf(g)) % DIM_COLORS.length];
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{ open: boolean; customerId: string | null }>({
    open: false,
    customerId: null,
  });

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login");
    }
  }, [status, router]);

  useEffect(() => {
    if (session) {
      fetchCustomers();
    }
  }, [session]);

  const fetchCustomers = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/customers?slug=${encodeURIComponent(slug)}`);
      if (response.ok) {
        const data = await response.json();
        setCustomers(data);
      }
    } catch (error) {
      console.error("Fehler beim Laden der Kunden:", error);
    } finally {
      setLoading(false);
    }
  };

  const deleteCustomer = async () => {
    if (!confirmDialog.customerId) return;
    try {
      const response = await fetch(`/api/customers/${confirmDialog.customerId}`, {
        method: "DELETE",
      });
      if (response.ok) {
        setCustomers(customers.filter((c) => c.id !== confirmDialog.customerId));
      }
    } catch (error) {
      console.error("Fehler:", error);
    }
  };

  const filteredCustomers = customers.filter((customer) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      customer.firstName.toLowerCase().includes(searchLower) ||
      customer.lastName.toLowerCase().includes(searchLower) ||
      customer.email?.toLowerCase().includes(searchLower) ||
      customer.phone?.includes(searchTerm)
    );
  });

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (status === "loading" || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <Loader2 className="w-8 h-8 animate-spin text-main-color" />
      </div>
    );
  }

  if (!session) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <Link href={`/${slug}`} className="flex items-center gap-1 text-main-color hover:underline">
              <ArrowLeft size={18} />
              Zurück
            </Link>
            <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Kundenverwaltung</h1>
            <span className="text-sm text-gray-500 dark:text-gray-400">({customers.length} Kunden)</span>
          </div>
          <button
            onClick={fetchCustomers}
            className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 transition-colors"
          >
            <RefreshCw size={16} />
            Aktualisieren
          </button>
        </div>

        <div className={`grid grid-cols-1 gap-4 mb-6 ${dimOptions.length === 2 ? "md:grid-cols-3" : "md:grid-cols-4"}`}>
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
            <p className="text-sm text-gray-500 dark:text-gray-400">Gesamt Kunden</p>
            <p className="text-2xl font-bold text-main-color">{customers.length}</p>
          </div>
          {dimOptions.slice(0, 3).map((g) => (
            <div key={g} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-sm text-gray-500 dark:text-gray-400">{PLURAL[g] ?? g}</p>
              <p className={`text-2xl font-bold ${colorOf(g)[0]}`}>{customers.filter((c) => c.gender === g).length}</p>
            </div>
          ))}
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 mb-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
            <input aria-label="Kunden suchen (Name, E-Mail, Telefon)"
              type="text"
              placeholder="Kunden suchen (Name, E-Mail, Telefon)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
            />
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700">
          {filteredCustomers.length === 0 ? (
            <div className="p-8 text-center text-gray-500 dark:text-gray-400">
              {searchTerm ? "Keine Kunden gefunden" : "Noch keine Kunden angelegt"}
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {filteredCustomers.map((customer) => (
                <div key={customer.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                  <div
                    className="p-4 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-main-color"
                    role="button"
                    tabIndex={0}
                    aria-expanded={expandedCustomer === customer.id}
                    onClick={() =>
                      setExpandedCustomer(expandedCustomer === customer.id ? null : customer.id)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setExpandedCustomer(expandedCustomer === customer.id ? null : customer.id);
                      }
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold ${dimOptions.length ? colorOf(customer.gender)[1] : "bg-main-color"}`}
                        >
                          {customer.firstName.charAt(0)}
                          {customer.lastName.charAt(0)}
                        </div>
                        <div>
                          <p className="font-medium text-gray-800 dark:text-gray-100">
                            {customer.firstName} {customer.lastName}
                          </p>
                          <div className="flex items-center gap-3 text-sm text-gray-500 dark:text-gray-400">
                            {customer.email && (
                              <span className="flex items-center gap-1">
                                <Mail size={14} />
                                {customer.email}
                              </span>
                            )}
                            {customer.phone && (
                              <span className="flex items-center gap-1">
                                <Phone size={14} />
                                {customer.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        {customer.totalPrice && (
                          <span
                            className="px-3 py-1 rounded-full text-sm font-medium text-white bg-main-color"
                          >
                            {formatEuro(customer.totalPrice)}
                          </span>
                        )}
                        <span className="text-sm text-gray-400 flex items-center gap-1">
                          <Calendar size={14} />
                          {formatDate(customer.createdAt)}
                        </span>
                        {expandedCustomer === customer.id ? (
                          <ChevronUp className="text-gray-400" size={18} />
                        ) : (
                          <ChevronDown className="text-gray-400" size={18} />
                        )}
                      </div>
                    </div>
                  </div>

                  {expandedCustomer === customer.id && (
                    <div className="px-4 pb-4 bg-gray-50 dark:bg-gray-700/30 border-t border-gray-100 dark:border-gray-700">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                        {customer.notes && (
                          <div className="bg-white dark:bg-gray-800 p-3 rounded-lg border border-gray-200 dark:border-gray-700">
                            <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Notizen</p>
                            <p className="text-gray-800 dark:text-gray-100">{customer.notes}</p>
                          </div>
                        )}
                        {customer.selectedAreas && customer.selectedAreas.length > 0 && (
                          <div className="bg-white dark:bg-gray-800 p-3 rounded-lg border border-gray-200 dark:border-gray-700">
                            <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Gewählte {vocab.terms.items}</p>
                            <ul className="text-sm text-gray-800 dark:text-gray-100 space-y-1">
                              {customer.selectedAreas.map((area, index) => (
                                <li key={index} className="flex justify-between">
                                  <span>{area.name}</span>
                                  <span className="text-gray-500 dark:text-gray-400">{formatEuro(area.price)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                      <CustomerPrivacyPanel
                        customer={customer}
                        onChanged={(patch) =>
                          setCustomers((all) => all.map((c) => (c.id === customer.id ? { ...c, ...patch } : c)))
                        }
                      />
                      <div className="flex justify-end gap-2 mt-4">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDialog({ open: true, customerId: customer.id });
                          }}
                          className="flex items-center gap-2 px-3 py-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                        >
                          <Trash2 size={16} />
                          Löschen
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ open, customerId: open ? confirmDialog.customerId : null })}
        title="Kunden löschen"
        description="Möchten Sie diesen Kunden wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden."
        confirmLabel="Löschen"
        cancelLabel="Abbrechen"
        variant="danger"
        onConfirm={deleteCustomer}
      />
    </div>
  );
}
