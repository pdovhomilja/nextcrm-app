import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreTarget } from "@/lib/crm/targets/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived target behind the target page's "not found", for a user restoreTarget allows; else null.
export const getArchivedTarget = async (targetId: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, targetId, {
    canRestore: canRestoreTarget,
    load: (id) => prismadb.crm_Targets.findUnique({ where: { id } }),
  });
};
