import prisma from "@/lib/prisma";
import type { LegalPageKey } from "@/lib/privacyText";

export async function legalPageContent(key: LegalPageKey): Promise<string | null> {
  const page = await prisma.legalPage.findUnique({ where: { key } });
  return page?.content.trim() ? page.content : null;
}
