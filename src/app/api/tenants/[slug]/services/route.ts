import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantAccess } from "@/lib/authz";

type Params = { params: Promise<{ slug: string }> };

const notFound = (what: string) =>
  NextResponse.json({ error: `${what} nicht gefunden` }, { status: 404 });

/** Stellt sicher, dass die Leistungsart zum selben Mandanten gehört. */
async function serviceTypeBelongsTo(serviceTypeId: string, tenantId: string) {
  const type = await prisma.tenantServiceType.findFirst({
    where: { id: serviceTypeId, tenantId },
    select: { id: true },
  });
  return type !== null;
}

export async function GET(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;

  const services = await prisma.tenantService.findMany({
    where: { tenantId: guard.value.tenant.id },
    include: { serviceType: true },
    orderBy: [{ gender: "asc" }, { sortOrder: "asc" }],
  });

  return NextResponse.json(services);
}

export async function POST(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;

  const body = await request.json();
  const { gender, serviceTypeId, name, priceArea5, priceArea3, priceSingle, sortOrder, isActive } = body;

  if (!gender || !serviceTypeId || !name || priceSingle == null) {
    return NextResponse.json({ error: "Pflichtfelder fehlen" }, { status: 400 });
  }
  if (!(await serviceTypeBelongsTo(serviceTypeId, tenant.id))) {
    return notFound("Leistungsart");
  }

  const service = await prisma.tenantService.create({
    data: {
      tenantId: tenant.id,
      gender,
      serviceTypeId,
      name,
      priceArea5: priceArea5 ?? null,
      priceArea3: priceArea3 ?? null,
      priceSingle,
      sortOrder: sortOrder ?? 0,
      isActive: isActive ?? true,
    },
    include: { serviceType: true },
  });

  return NextResponse.json(service, { status: 201 });
}

export async function PUT(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;

  const body = await request.json();
  const { id, gender, serviceTypeId, name, priceArea5, priceArea3, priceSingle, sortOrder, isActive } = body;

  if (!id) {
    return NextResponse.json({ error: "Service ID fehlt" }, { status: 400 });
  }
  const existing = await prisma.tenantService.findFirst({ where: { id, tenantId: tenant.id } });
  if (!existing) return notFound("Service");
  if (serviceTypeId && !(await serviceTypeBelongsTo(serviceTypeId, tenant.id))) {
    return notFound("Leistungsart");
  }

  const service = await prisma.tenantService.update({
    where: { id },
    data: {
      gender,
      serviceTypeId,
      name,
      priceArea5: priceArea5 ?? null,
      priceArea3: priceArea3 ?? null,
      priceSingle,
      sortOrder,
      isActive,
    },
    include: { serviceType: true },
  });

  return NextResponse.json(service);
}

export async function DELETE(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "Service ID fehlt" }, { status: 400 });
  }

  const { count } = await prisma.tenantService.deleteMany({
    where: { id, tenantId: guard.value.tenant.id },
  });
  if (count === 0) return notFound("Service");

  return NextResponse.json({ success: true });
}
