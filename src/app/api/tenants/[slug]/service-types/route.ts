import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantAccess, requireTenantOwner } from "@/lib/authz";

type Params = { params: Promise<{ slug: string }> };

const notFound = () =>
  NextResponse.json({ error: "Leistungsart nicht gefunden" }, { status: 404 });

export async function GET(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;

  const serviceTypes = await prisma.tenantServiceType.findMany({
    where: { tenantId: guard.value.tenant.id },
    orderBy: { sortOrder: "asc" },
  });

  return NextResponse.json(serviceTypes);
}

export async function POST(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const body = await request.json();
  const { name, sortOrder } = body;

  if (!name) {
    return NextResponse.json({ error: "Name ist ein Pflichtfeld" }, { status: 400 });
  }

  const serviceType = await prisma.tenantServiceType.create({
    data: {
      tenantId: guard.value.tenant.id,
      name,
      sortOrder: sortOrder ?? 0,
      isActive: true,
    },
  });

  return NextResponse.json(serviceType, { status: 201 });
}

export async function PUT(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const body = await request.json();
  const { id, name, sortOrder, isActive } = body;

  if (!id) {
    return NextResponse.json({ error: "ServiceType ID fehlt" }, { status: 400 });
  }
  const existing = await prisma.tenantServiceType.findFirst({
    where: { id, tenantId: guard.value.tenant.id },
  });
  if (!existing) return notFound();

  const serviceType = await prisma.tenantServiceType.update({
    where: { id },
    data: { name, sortOrder, isActive },
  });

  return NextResponse.json(serviceType);
}

export async function DELETE(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "ServiceType ID fehlt" }, { status: 400 });
  }

  // Zugehörige Leistungen werden per onDelete: Cascade mitgelöscht.
  const { count } = await prisma.tenantServiceType.deleteMany({
    where: { id, tenantId: guard.value.tenant.id },
  });
  if (count === 0) return notFound();

  return NextResponse.json({ success: true });
}
