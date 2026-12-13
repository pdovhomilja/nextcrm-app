import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreTargetList } from "@/lib/crm/target-lists/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived target list behind the target list page's "not found", for a user restoreTargetList allows; else null.
export const getArchivedTargetList = async (targetListId: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, targetListId, {
    canRestore: canRestoreTargetList,
    load: (id) => prismadb.crm_TargetLists.findUnique({ where: { id } }),
  });
};
