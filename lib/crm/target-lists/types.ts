/** Target list fields a caller may set. A key left out is not touched. */
export interface TargetListInput {
  name?: string;
  description?: string;
  status?: boolean;
}

/**
 * The keys of TargetListInput, as a record so the compiler keeps the two in step. The service copies only
 * these keys from its input, so a caller cannot write the creator or deletedAt through it.
 */
const FIELDS: Record<keyof TargetListInput, true> = { name: true, description: true, status: true };
export const TARGET_LIST_FIELDS = Object.keys(FIELDS) as (keyof TargetListInput)[];

export type TargetListErrorCode = "forbidden";

/** Domain error; each caller maps it to its own response. */
export class TargetListError extends Error {
  constructor(public readonly code: TargetListErrorCode, message?: string) {
    super(message ?? code);
    this.name = "TargetListError";
  }
}
