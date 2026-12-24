import jsPDF from "jspdf";
import { formatEuro } from "./format";
import { FinancingConfig, financingOffer, financingTermsLine, formatCents } from "./financing";
import { INTERVAL_NOUN } from "./lineText";
import type { Interval } from "./quote";
import { DEFAULT_VOCABULARY, type Vocabulary } from "./terms";

export interface TenantPDFConfig {
  name?: string;
  mainColor?: string;
  logoUrl?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  website?: string | null;
  financing?: FinancingConfig | null;
  /** Begriffe und Dimension des Mandanten (Tabellenkopf, "Geschlecht: …") */
  vocabulary?: Vocabulary;
}

export interface PDFLine {
  name: string;
  price: number;
  /** z. B. "12 m² × 5,00 €" */
  detail?: string;
  interval?: Interval;
  priceFrom?: boolean;
}

export interface PDFData {
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  /** Wert der Dimension (z. B. "Frau", "SUV"); leer = nicht drucken */
  gender: string;
  selectedAreas: PDFLine[];
  /** Wiederkehrende Summen (z. B. monatlich) */
  recurring?: { label: string; subtotal: number; discount: number; total: number }[];
  /** Gesamtbetrag ist ein "ab"-Betrag */
  priceFrom?: boolean;
  subtotal: number;
  discountPercent: number;
  /** Rabattbetrag in Euro, wie vom Rechenkern berechnet (sonst aus Prozent abgeleitet) */
  discountAmount?: number;
  total: number;
  date: Date;
  /** Gültig bis (aus dem gespeicherten Angebot) */
  validUntil?: Date | null;
  tenant?: TenantPDFConfig;
}

type RGB = [number, number, number];

const DEFAULT_COLOR: RGB = [5, 150, 105]; // #059669, neutraler Standard
const TEXT_COLOR: RGB = [51, 51, 51];
const MUTED_COLOR: RGB = [128, 128, 128];
const MARGIN = 20;

function hexToRgb(hex: string): RGB {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)]
    : DEFAULT_COLOR;
}

const euro = formatEuro;

/**
 * Lädt das Logo (URL oder data:-URL, auch SVG) und wandelt es für jsPDF in PNG um.
 * Gelingt das nicht (z. B. fremde Domain ohne CORS), wird das PDF ohne Logo erstellt.
 */
async function loadLogo(src: string): Promise<{ data: string; width: number; height: number } | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Logo konnte nicht geladen werden"));
      img.src = src;
    });
    const naturalW = img.naturalWidth || 400;
    const naturalH = img.naturalHeight || 200;
    const scale = Math.min(1, 800 / naturalW) * 2; // scharf genug für den Druck
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(naturalW * scale);
    canvas.height = Math.round(naturalH * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/png"), width: naturalW, height: naturalH };
  } catch (error) {
    console.warn("PDF ohne Logo:", error);
    return null;
  }
}

export async function generateQuotePDF(data: PDFData): Promise<Blob> {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const right = pageWidth - MARGIN;

  const mainColor: RGB = data.tenant?.mainColor ? hexToRgb(data.tenant.mainColor) : DEFAULT_COLOR;
  const companyName = data.tenant?.name || "Gentle Calc";
  const contactLines = [
    data.tenant?.contactPhone && `Tel. ${data.tenant.contactPhone}`,
    data.tenant?.contactEmail,
    data.tenant?.website,
  ].filter(Boolean) as string[];

  let yPos = MARGIN;

  // ---- Kopf: Logo (oder Name) links, Kontakt rechts ----
  const logo = data.tenant?.logoUrl ? await loadLogo(data.tenant.logoUrl) : null;
  let headerBottom = yPos;
  if (logo) {
    const maxW = 60;
    const maxH = 24;
    const ratio = Math.min(maxW / logo.width, maxH / logo.height);
    const w = logo.width * ratio;
    const h = logo.height * ratio;
    doc.addImage(logo.data, "PNG", MARGIN, yPos - 4, w, h);
    headerBottom = yPos - 4 + h;
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(...mainColor);
    doc.text(companyName, MARGIN, yPos + 4);
    headerBottom = yPos + 6;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED_COLOR);
  let contactY = yPos;
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...TEXT_COLOR);
  doc.text(companyName, right, contactY, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...MUTED_COLOR);
  for (const line of contactLines) {
    contactY += 4.5;
    doc.text(line, right, contactY, { align: "right" });
  }

  yPos = Math.max(headerBottom, contactY) + 8;
  doc.setDrawColor(...mainColor);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, yPos, right, yPos);
  doc.setLineWidth(0.2);

  // ---- Titel und Datum ----
  yPos += 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...mainColor);
  doc.text("Kostenvoranschlag", MARGIN, yPos);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...TEXT_COLOR);
  doc.text(`Datum: ${data.date.toLocaleDateString("de-DE")}`, right, yPos, { align: "right" });
  if (data.validUntil) {
    doc.text(`Gültig bis: ${data.validUntil.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}`, right, yPos + 5, { align: "right" });
  }

  // ---- Kunde ----
  yPos += 12;
  doc.setFontSize(11);
  doc.text(`Kunde: ${data.customerName}`, MARGIN, yPos);
  const vocab = data.tenant?.vocabulary ?? DEFAULT_VOCABULARY;
  if (vocab.dimension && data.gender) {
    yPos += 6;
    doc.text(`${vocab.dimension.label}: ${data.gender}`, MARGIN, yPos);
  }
  if (data.customerEmail) {
    yPos += 6;
    doc.text(`E-Mail: ${data.customerEmail}`, MARGIN, yPos);
  }
  if (data.customerPhone) {
    yPos += 6;
    doc.text(`Telefon: ${data.customerPhone}`, MARGIN, yPos);
  }

  yPos += 12;

  // ---- Tabelle ----
  const drawTableHeader = () => {
    doc.setFillColor(...mainColor);
    doc.rect(MARGIN, yPos, pageWidth - 2 * MARGIN, 8, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(vocab.terms.item, MARGIN + 5, yPos + 5.5);
    doc.text("Preis", right - 5, yPos + 5.5, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...TEXT_COLOR);
    yPos += 12;
  };
  drawTableHeader();

  data.selectedAreas.forEach((area, index) => {
    if (yPos > pageHeight - 40) {
      doc.addPage();
      yPos = MARGIN;
      drawTableHeader();
    }
    const bg = index % 2 === 0 ? 245 : 255;
    const height = area.detail ? 12 : 8;
    doc.setFillColor(bg, bg, bg);
    doc.rect(MARGIN, yPos - 4, pageWidth - 2 * MARGIN, height, "F");
    doc.text(area.name, MARGIN + 5, yPos + 1);
    const price = `${area.priceFrom ? "ab " : ""}${euro(area.price)}${area.interval ? ` / ${INTERVAL_NOUN[area.interval]}` : ""}`;
    doc.text(price, right - 5, yPos + 1, { align: "right" });
    if (area.detail) {
      doc.setFontSize(8);
      doc.setTextColor(...MUTED_COLOR);
      doc.text(area.detail, MARGIN + 5, yPos + 5.5);
      doc.setFontSize(10);
      doc.setTextColor(...TEXT_COLOR);
    }
    yPos += height;
  });

  // ---- Summen ----
  if (yPos > pageHeight - 80) {
    doc.addPage();
    yPos = MARGIN;
  }
  yPos += 6;
  doc.setDrawColor(200, 200, 200);
  doc.line(MARGIN, yPos, right, yPos);
  yPos += 8;

  doc.text("Zwischensumme:", 110, yPos);
  doc.text(euro(data.subtotal), right - 5, yPos, { align: "right" });

  if (data.discountPercent > 0) {
    yPos += 7;
    doc.setTextColor(220, 53, 69);
    doc.text(`Rabatt (${String(data.discountPercent).replace(".", ",")} %):`, 110, yPos);
    doc.text(`-${euro(data.discountAmount ?? (data.subtotal * data.discountPercent) / 100)}`, right - 5, yPos, {
      align: "right",
    });
  }

  yPos += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...mainColor);
  const recurring = data.recurring ?? [];
  doc.text(recurring.length > 0 ? "Einmalig:" : "Gesamtbetrag:", 110, yPos);
  doc.text(`${data.priceFrom ? "ab " : ""}${euro(data.total)}`, right - 5, yPos, { align: "right" });
  doc.setFont("helvetica", "normal");
  for (const r of recurring) {
    yPos += 8;
    doc.setFontSize(12);
    doc.setTextColor(...mainColor);
    doc.text(`Zzgl. ${r.label}:`, 110, yPos);
    doc.text(`${data.priceFrom ? "ab " : ""}${euro(r.total)}`, right - 5, yPos, { align: "right" });
    if (r.discount > 0) {
      yPos += 5;
      doc.setFontSize(8);
      doc.setTextColor(...MUTED_COLOR);
      doc.text(`(${euro(r.subtotal)} abzüglich ${euro(r.discount)} Rabatt)`, right - 5, yPos, { align: "right" });
    }
  }
  if (data.priceFrom) {
    yPos += 7;
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_COLOR);
    doc.text("„ab“-Preise: Der endgültige Preis hängt vom tatsächlichen Aufwand ab.", MARGIN, yPos);
  }
  doc.setFontSize(10);
  doc.setTextColor(...TEXT_COLOR);

  // ---- Finanzierung (nur bei vollständiger Konfiguration des Mandanten) ----
  const financing = data.tenant?.financing;
  const offer = financing ? financingOffer(data.total, financing) : null;
  if (financing && offer?.kind === "examples") {
    const textWidth = pageWidth - 2 * MARGIN;
    const ensureSpace = (needed: number) => {
      if (yPos + needed > pageHeight - 25) {
        doc.addPage();
        yPos = MARGIN;
      }
    };
    yPos += 18;
    ensureSpace(12 + offer.examples.length * 5.5);
    doc.setFontSize(11);
    doc.setTextColor(...TEXT_COLOR);
    doc.text(`Finanzierung über ${financing.provider} – Beispielrechnung:`, MARGIN, yPos);
    doc.setFontSize(9);
    for (const e of offer.examples) {
      yPos += 5.5;
      doc.text(
        `${e.months} Monate: ${formatCents(e.monthlyCents)} / Monat, Gesamtbetrag ${formatCents(e.totalCents)}`,
        MARGIN + 5,
        yPos
      );
    }
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_COLOR);
    for (const text of [financingTermsLine(financing, offer.amountCents), financing.legalText]) {
      const lines: string[] = doc.splitTextToSize(text, textWidth);
      yPos += 6;
      ensureSpace(lines.length * 3.6);
      doc.text(lines, MARGIN, yPos);
      yPos += (lines.length - 1) * 3.6;
    }
  }

  // ---- Fußzeile auf jeder Seite ----
  const footerContact = [companyName, ...contactLines].join("  ·  ");
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_COLOR);
    doc.text(
      data.validUntil
        ? `Dieses Angebot ist unverbindlich und gültig bis ${data.validUntil.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}.`
        : "Dieses Angebot ist unverbindlich. Gültigkeitsdauer: 30 Tage.",
      pageWidth / 2,
      pageHeight - 17,
      { align: "center" }
    );
    doc.text(footerContact, pageWidth / 2, pageHeight - 12, { align: "center" });
    if (pages > 1) {
      doc.text(`Seite ${page} von ${pages}`, right, pageHeight - 12, { align: "right" });
    }
  }

  return doc.output("blob");
}

export function downloadPDF(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
