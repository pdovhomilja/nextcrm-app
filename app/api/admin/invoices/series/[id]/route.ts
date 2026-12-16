import { NextRequest, NextResponse } from "next/server";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { prismadb } from "@/lib/prisma";
import { highestUsedCounter, seriesTemplateError } from "@/lib/invoices/numbering";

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
  let continueAt = {};
  if (body.prefixTemplate !== undefined || body.resetPolicy !== undefined) {
    const stored = await prismadb.invoice_Series.findUniqueOrThrow({ where: { id } });
    const prefixTemplate = body.prefixTemplate ?? stored.prefixTemplate;
    const resetPolicy = body.resetPolicy ?? stored.resetPolicy;
    // The form sends every field: an older series that breaks the rule can still be renamed or switched off
    const changed = prefixTemplate !== stored.prefixTemplate || resetPolicy !== stored.resetPolicy;
    const templateError = changed ? seriesTemplateError(prefixTemplate, resetPolicy) : null;
    if (templateError) return NextResponse.json({ error: templateError }, { status: 400 });
    // Go on after the last number invoices have with the new template this period, never in an older hole
    if (changed) {
      const now = new Date();
      continueAt = {
        counter: await highestUsedCounter(prismadb, prefixTemplate, now),
        currentYear: now.getUTCFullYear(),
        currentMonth: now.getUTCMonth() + 1,
      };
    }
  }

  const series = await prismadb.invoice_Series.update({
    where: { id },
    data: {
      ...(body.name !== undefined && { name: body.name }),
      ...(body.prefixTemplate !== undefined && { prefixTemplate: body.prefixTemplate }),
      ...(body.resetPolicy !== undefined && { resetPolicy: body.resetPolicy }),
      ...(body.isDefault !== undefined && { isDefault: body.isDefault }),
      ...(body.active !== undefined && { active: body.active }),
      ...continueAt,
    },
  });

  return NextResponse.json({ data: series });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const denied = await ensureAdmin();
  if (denied) return denied;

  // Deleting clears the series on its invoices. Serializable: an invoice issued meanwhile makes it fail.
  const inUse = await prismadb.$transaction(async (tx) => {
    const numbered = await tx.invoices.findFirst({ where: { seriesId: id, number: { not: null } }, select: { id: true } });
    if (!numbered) await tx.invoice_Series.delete({ where: { id } });
    return numbered !== null;
  }, { isolationLevel: "Serializable" });
  if (inUse) return NextResponse.json({ error: "seriesInUse" }, { status: 409 });

  return NextResponse.json({ success: true });
}
