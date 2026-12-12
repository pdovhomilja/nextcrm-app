import { prismadb } from "@/lib/prisma";
import { isUuidString } from "@/lib/authz/ids";
import type { AuthzUser } from "@/lib/authz/session";

// The archived-record page, for every soft-deletable record type. A record's detail
// page renders "not found" for an archived (soft-deleted) record. A user its restore
// allows sees it instead, read-only and marked archived, with Restore; everyone else
// still gets "not found", which does not tell an archived record from a missing one.
// A type adopts it with its restore's own check (`canRestore`) and a loader for the
// deleted row, so who may see an archived record is always who may restore it.

export interface ArchivedRecord<T> {
  record: T;
  archivedAt: Date;
  /** The name (else the email) of the user who archived it; null when unknown. */
  archivedBy: string | null;
}

interface ArchivedRecordSource<T> {
  /** The restore's permission check for this type: true only for an archived record the user may restore. */
  canRestore: (user: AuthzUser, id: string) => Promise<boolean>;
  /** Reads the row with its deletedAt/deletedBy, whatever its state. */
  load: (id: string) => Promise<T | null>;
}

export async function findArchivedRecord<T extends { deletedAt: Date | null; deletedBy: string | null }>(
  user: AuthzUser,
  id: string,
  { canRestore, load }: ArchivedRecordSource<T>,
): Promise<ArchivedRecord<T> | null> {
  // A malformed id is a missing record, not a query error.
  if (!isUuidString(id)) return null;
  if (!(await canRestore(user, id))) return null;
  const record = await load(id);
  // A row restored between the check and the read is live again: the normal page shows it.
  if (!record?.deletedAt) return null;
  const by = record.deletedBy
    ? await prismadb.users.findUnique({ where: { id: record.deletedBy }, select: { name: true, email: true } })
    : null;
  return { record, archivedAt: record.deletedAt, archivedBy: by?.name || by?.email || null };
}
