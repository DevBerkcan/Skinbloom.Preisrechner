import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { loadOwnCustomer } from "@/lib/customerAccess";

type Params = { params: Promise<{ id: string }> };

/** Zugriffsprotokoll eines Kunden (wer hat wann was getan). */
export async function GET(_request: NextRequest, { params }: Params) {
  const result = await loadOwnCustomer(params);
  if (!result.ok) return result.response;

  const entries = await prisma.auditLog.findMany({
    where: { customerId: result.customer.id },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const adminIds = [...new Set(entries.map((e) => e.adminId).filter((x): x is string => Boolean(x)))];
  const admins = await prisma.admin.findMany({ where: { id: { in: adminIds } }, select: { id: true, username: true } });
  const nameOf = new Map(admins.map((a) => [a.id, a.username]));
  return NextResponse.json(
    entries.map((e) => ({
      createdAt: e.createdAt,
      action: e.action,
      admin: e.adminId ? nameOf.get(e.adminId) ?? "gelöschter Zugang" : "System",
    }))
  );
}
