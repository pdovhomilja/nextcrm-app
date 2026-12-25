import { NextRequest, NextResponse } from "next/server";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { prismadb } from "@/lib/prisma";
import { vatTreatmentSchema } from "@/types/invoice";

async function ensureAdmin(): Promise<NextResponse | null> {
  try {
    await requireRole(["admin"]);
    return null;
  } catch (e) {
    if (e instanceof AuthorizationError)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (e instanceof AuthenticationError)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    throw e;
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const denied = await ensureAdmin();
  if (denied) return denied;

  const body = await request.json();
  const treatment = vatTreatmentSchema.safeParse(body);
  if (!treatment.success) {
    return NextResponse.json({ error: "Invalid VAT category or VATEX code" }, { status: 400 });
  }

  const taxRate = await prismadb.invoice_TaxRates.update({
    where: { id },
    data: {
      ...(body.name !== undefined && { name: body.name }),
      ...(body.rate !== undefined && { rate: body.rate }),
      ...(body.isDefault !== undefined && { isDefault: body.isDefault }),
      ...(body.active !== undefined && { active: body.active }),
      ...treatment.data,
    },
  });

  return NextResponse.json({ data: taxRate });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const denied = await ensureAdmin();
  if (denied) return denied;

  try {
    await prismadb.invoice_TaxRates.delete({ where: { id } });
  } catch (e) {
    // The database refuses it while a recurring invoice uses the rate
    if ((e as { code?: string }).code === "P2003") {
      return NextResponse.json({ error: "taxRateInUse" }, { status: 409 });
    }
    throw e;
  }
  return NextResponse.json({ success: true });
}
