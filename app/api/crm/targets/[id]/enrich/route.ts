import {
  requireAuthenticated,
  assertCanWriteTarget,
  unauthorizedResponse,
  notFoundOrForbiddenResponse,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { NextRequest, NextResponse } from "next/server";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return unauthorizedResponse();
    throw e;
  }
  try {
    await assertCanWriteTarget(user, id);
  } catch (e) {
    if (e instanceof AuthorizationError) return notFoundOrForbiddenResponse();
    throw e;
  }
  const body = await request.json().catch(() => ({}));
  // Created here, so that the job is in the list at once and can be marked as failed whatever happens to it.
  const { id: enrichmentId } = await prismadb.crm_Target_Enrichment.create({
    data: { targetId: id, status: "PENDING", triggeredBy: user.id },
    select: { id: true },
  });
  await inngest.send({
    name: "enrich/target.run",
    data: { targetId: id, enrichmentId, triggeredBy: user.id, force: body.force ?? false },
  });
  return NextResponse.json({ queued: true });
}
