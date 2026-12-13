import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreLead } from "@/lib/crm/leads/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived lead behind the lead page's "not found", for a user restoreLead allows; else null.
export const getArchivedLead = async (leadId: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, leadId, {
    canRestore: canRestoreLead,
    load: (id) =>
      prismadb.crm_Leads.findUnique({
        where: { id },
        include: {
          assigned_to_user: { select: { name: true } },
          assigned_accounts: { select: { name: true } },
        },
      }),
  });
};
