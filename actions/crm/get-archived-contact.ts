import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreContact } from "@/lib/crm/contacts/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived contact behind the contact page's "not found", for a user restoreContact allows; else null.
export const getArchivedContact = async (contactId: string) => {
  let user;
  try {
    user = await requireAuthenticated({ partner: true });
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, contactId, {
    canRestore: canRestoreContact,
    load: (id) =>
      prismadb.crm_Contacts.findUnique({
        where: { id },
        include: {
          assigned_to_user: { select: { name: true } },
          assigned_accounts: { select: { name: true } },
        },
      }),
  });
};
