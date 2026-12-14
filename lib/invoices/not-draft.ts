/**
 * For the `catch` of a write that repeats the draft check in its where: an invoice issued or
 * cancelled meanwhile stays as it is (P2025).
 */
export function notDraft(e: unknown) {
  if ((e as { code?: string }).code === "P2025") return { error: "NOT_DRAFT" as const };
  throw e;
}
