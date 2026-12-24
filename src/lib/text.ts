/** Reine Text-Helfer (auch im Browser nutzbar). */
export const countLinks = (text: string) => (text.match(/https?:\/\/|www\./gi) ?? []).length;

/** Steuerzeichen entfernen (außer Zeilenumbruch/Tab), trimmen, kürzen. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const v = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  return v ? v.slice(0, max) : null;
}

export const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;
