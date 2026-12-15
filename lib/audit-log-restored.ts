// Audit entity types that can be restored, and the model that holds each.
export const RESTORABLE_MODELS: Record<string, string> = {
  account: "crm_Accounts",
  contact: "crm_Contacts",
  lead: "crm_Leads",
  opportunity: "crm_Opportunities",
  contract: "crm_Contracts",
  target: "crm_Targets",
  target_list: "crm_TargetLists",
  product: "crm_Products",
};

// lib/audit-log-restored.ts
// Pure helper for the admin audit log: marks a `deleted` row whose record is
// back, so the table shows "Restored" instead of a second Restore button.

export interface RestoredRow {
  entityType: string;
  entityId: string;
  createdAt: Date;
  user: { name: string | null } | null;
}

export interface RestoredInfo {
  /** When the record was restored, from the later `restored` audit row. */
  at: Date | null;
  /** Who restored it, from that row. */
  by: string | null;
}

interface DeletedRow {
  action: string;
  entityType: string;
  entityId: string;
  createdAt: Date;
}

/**
 * For each `deleted` entry: the earliest `restored` row after it wins; with
 * none, a record that is live again (`liveKeys`, "type:id") reads as plain
 * "Restored"; otherwise the record is still archived and keeps Restore.
 * Every other entry gets `restored: null`.
 */
export function withRestoredState<T extends DeletedRow>(
  entries: T[],
  restoredRows: RestoredRow[],
  liveKeys: Set<string>,
): (T & { restored: RestoredInfo | null })[] {
  return entries.map((entry) => {
    if (entry.action !== "deleted") return { ...entry, restored: null };
    const entryTime = new Date(entry.createdAt).getTime();
    let later: RestoredRow | null = null;
    for (const row of restoredRows) {
      if (row.entityType !== entry.entityType || row.entityId !== entry.entityId) continue;
      const t = new Date(row.createdAt).getTime();
      if (t <= entryTime) continue;
      if (!later || t < new Date(later.createdAt).getTime()) later = row;
    }
    if (later) return { ...entry, restored: { at: later.createdAt, by: later.user?.name ?? null } };
    if (liveKeys.has(`${entry.entityType}:${entry.entityId}`)) {
      return { ...entry, restored: { at: null, by: null } };
    }
    return { ...entry, restored: null };
  });
}
