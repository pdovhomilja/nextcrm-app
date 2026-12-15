// Pure stage-kind helpers, safe to import from client components.

type StageLike = { stage_kind?: string | null } | null | undefined;

/** A "qualified" stage needs an approved quote to enter (lib/crm/approval-gate.ts). */
export function isQualifiedStage(stage: StageLike): boolean {
  return stage?.stage_kind === "qualified";
}

/**
 * The stages a new deal may start in. A new deal has no approved quote, so the
 * approval gate refuses every qualified stage on create; the create UI does not
 * offer them.
 */
export function stagesOpenForCreate<T extends { stage_kind?: string | null }>(stages: T[]): T[] {
  return stages.filter((stage) => !isQualifiedStage(stage));
}

/**
 * The automation that runs on the deals in a stage: the approval gate, the follow-ups and the kill rule on
 * "qualified", the check-ins on "care". The other kinds start nothing. Moving deals between stages with a
 * different one, without the usual stage change, would skip the gate or leave the follow-ups out.
 */
export function automationOfStage(stage: StageLike): string | null {
  const kind = stage?.stage_kind;
  return kind === "qualified" || kind === "care" ? kind : null;
}
