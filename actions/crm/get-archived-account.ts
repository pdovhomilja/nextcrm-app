import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreAccount } from "@/lib/crm/accounts/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived account behind the account page's "not found", for a user restoreAccount allows; else null.
export const getArchivedAccount = async (accountId: string) => {
  let user;
  try {
    user = await requireAuthenticated({ partner: true });
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, accountId, {
    canRestore: canRestoreAccount,
    load: (id) =>
      prismadb.crm_Accounts.findUnique({
        where: { id },
        include: { assigned_to_user: { select: { name: true } } },
      }),
  });
};
