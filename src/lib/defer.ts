import { after } from "next/server";

/**
 * Arbeit nach der Antwort erledigen (E-Mails, Webhooks), damit öffentliche Formulare schnell antworten.
 * Außerhalb einer Next.js-Anfrage (z. B. in Tests) wird direkt gewartet.
 */
export async function defer(task: () => Promise<unknown>): Promise<void> {
  const safe = async () => {
    try {
      await task();
    } catch (error) {
      console.error("Hintergrundaufgabe fehlgeschlagen:", error);
    }
  };
  try {
    after(safe);
  } catch {
    await safe();
  }
}
