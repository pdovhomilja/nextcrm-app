import { NextRequest, NextResponse } from "next/server";
import { prismadb } from "@/lib/prisma";
import { AgentEnrichmentStrategy } from "@/lib/enrichment/strategies/agent-enrichment-strategy";
import { LIVE, LIVE_SEARCHES_PER_HOUR, RUNS_AT_ONCE, SEARCH_FAILED } from "@/lib/enrichment/runs";
import type { EnrichmentField } from "@/lib/enrichment/types";
import type { StoredEnrichmentResult } from "@/lib/enrichment/types/stored-result";
import { validateEnrichRequest } from "./validate";
import { getApiKey } from "@/lib/api-keys";
import {
  requireAuthenticated,
  assertCanWriteContact,
  assertCanCancelContactEnrichment,
  unauthorizedResponse,
  notFoundOrForbiddenResponse,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";

export const runtime = "nodejs";

// In-memory session map: sessionId → { controller, enrichmentId, userId }, kept until the search ends.
// Works correctly in single-process deployments. For multi-replica, use Redis.
const activeSessions = new Map<string, { controller: AbortController; enrichmentId: string; userId: string }>();

export async function POST(request: NextRequest) {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return unauthorizedResponse();
    throw e;
  }

  const body = await request.json();
  const validationError = validateEnrichRequest(body);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }
  const { contactId, fields } = body as { contactId: string; fields: EnrichmentField[] };

  try {
    await assertCanWriteContact(user, contactId);
  } catch (e) {
    if (e instanceof AuthorizationError) return notFoundOrForbiddenResponse();
    throw e;
  }

  const firecrawlApiKey = await getApiKey("FIRECRAWL", user.id);
  const openaiApiKey = await getApiKey("OPENAI", user.id);
  if (!firecrawlApiKey || !openaiApiKey) {
    return NextResponse.json({ error: "NO_API_KEY" }, { status: 402 });
  }

  const contact = await prismadb.crm_Contacts.findUnique({
    where: { id: contactId },
    select: { id: true, email: true },
  });

  if (!contact) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }
  if (!contact.email) {
    return NextResponse.json(
      { error: "Contact has no email. Add an email to enable enrichment." },
      { status: 422 }
    );
  }

  // A live request cannot wait like a queued job, so over the limit it is refused.
  const usedThisHour = await prismadb.crm_Contact_Enrichment.count({
    where: {
      triggeredBy: user.id,
      result: { path: ["live"], equals: true },
      createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
    },
  });
  // Nothing is awaited between this count and taking the place, so parallel requests cannot slip through.
  const searching = Array.from(activeSessions.values()).filter((s) => s.userId === user.id).length;
  if (usedThisHour >= LIVE_SEARCHES_PER_HOUR || searching >= RUNS_AT_ONCE) {
    return NextResponse.json({ error: "Enrichment limit reached. Try again later." }, { status: 429 });
  }
  const sessionId = crypto.randomUUID();
  const abortController = new AbortController();
  const session = { controller: abortController, enrichmentId: "", userId: user.id };
  activeSessions.set(sessionId, session);

  const enrichmentRecord = await prismadb.crm_Contact_Enrichment.create({
    data: {
      contactId,
      status: "RUNNING",
      fields: fields.map((f) => f.name),
      triggeredBy: user.id,
      result: LIVE,
    },
  }).catch((e) => {
    activeSessions.delete(sessionId);
    throw e;
  });
  session.enrichmentId = enrichmentRecord.id;

  request.signal.addEventListener("abort", () => {
    abortController.abort();
  });

  const encoder = new TextEncoder();
  const strategy = new AgentEnrichmentStrategy(openaiApiKey, firecrawlApiKey);

  const stream = new ReadableStream({
    async start(controller) {
      const enqueue = (data: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));

      try {
        enqueue({ type: "session", sessionId });

        const result = await strategy.enrichRow(
          { email: contact.email! },
          fields,
          "email",
          undefined,
          (message: string, type: string, sourceUrl?: string) => {
            enqueue({ type: "agent_progress", message, messageType: type, sourceUrl });
          }
        );

        if (result.status === "error") throw new Error(SEARCH_FAILED);

        const stored: StoredEnrichmentResult = {
          enrichments: result.enrichments,
          status: result.status as "completed" | "error" | "skipped",
          error: result.error,
        };

        await prismadb.crm_Contact_Enrichment.update({
          where: { id: enrichmentRecord.id },
          data: { status: "COMPLETED", result: { ...stored, ...LIVE } as object, error: null },
        });

        enqueue({ type: "result", result: stored, enrichmentId: enrichmentRecord.id });
        enqueue({ type: "complete" });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        await prismadb.crm_Contact_Enrichment.update({
          where: { id: enrichmentRecord.id },
          data: { status: "FAILED", error: message },
        }).catch(() => {});
        enqueue({ type: "error", error: message });
      } finally {
        activeSessions.delete(sessionId);
        controller.close();
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

// ---- CANCEL ENDPOINT (DELETE /api/crm/contacts/enrich?sessionId=...) ----
// Called by the drawer's Cancel button. Also triggered server-side via request.signal abort on disconnect.
export async function DELETE(request: NextRequest) {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return unauthorizedResponse();
    throw e;
  }

  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const entry = activeSessions.get(sessionId);
  if (!entry) {
    return notFoundOrForbiddenResponse();
  }

  try {
    await assertCanCancelContactEnrichment(user, entry.enrichmentId);
  } catch (e) {
    if (e instanceof AuthorizationError) return notFoundOrForbiddenResponse();
    throw e;
  }

  // The search itself runs on and is paid, so its place stays taken until it ends.
  entry.controller.abort();

  await prismadb.crm_Contact_Enrichment.update({
    where: { id: entry.enrichmentId },
    data: { status: "FAILED", error: "Cancelled by user" },
  }).catch(() => {});

  return NextResponse.json({ success: true });
}
