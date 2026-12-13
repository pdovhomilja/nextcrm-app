import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreContract } from "@/lib/crm/contracts/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived contract behind the contract page's "not found", for a user restoreContract allows; else null.
export const getArchivedContract = async (contractId: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, contractId, {
    canRestore: canRestoreContract,
    load: (id) =>
      prismadb.crm_Contracts.findUnique({
        where: { id },
        include: {
          assigned_to_user: { select: { name: true } },
          assigned_account: { select: { name: true } },
        },
      }),
  });
};
