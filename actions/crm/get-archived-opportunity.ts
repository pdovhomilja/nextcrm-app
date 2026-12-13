import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreOpportunity } from "@/lib/crm/opportunities/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived opportunity behind the opportunity page's "not found", for a user restoreOpportunity allows; else null.
export const getArchivedOpportunity = async (opportunityId: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, opportunityId, {
    canRestore: canRestoreOpportunity,
    load: (id) =>
      prismadb.crm_Opportunities.findUnique({
        where: { id },
        include: {
          assigned_to_user: { select: { name: true } },
          assigned_account: { select: { name: true } },
          assigned_sales_stage: { select: { name: true } },
        },
      }),
  });
};
