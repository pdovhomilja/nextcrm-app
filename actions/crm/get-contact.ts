import { prismadb } from "@/lib/prisma";
import {
  requireAuthenticated,
  assertCanReadContact,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";

export const getContact = async (contactId: string) => {
  // A malformed id is a missing record, not a query error.
  if (!isUuidString(contactId)) return null;

  let user;
  try {
    user = await requireAuthenticated({ partner: true });
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }

  try {
    await assertCanReadContact(user, contactId);
  } catch (e) {
    if (e instanceof AuthorizationError) return null;
    throw e;
  }

  const data = await prismadb.crm_Contacts.findFirst({
    where: {
      id: contactId,
      deletedAt: null,
    },
    include: {
      // Include opportunities through ContactsToOpportunities junction table
      opportunities: {
        include: {
          opportunity: {
            select: {
              id: true,
              name: true,
              sales_stage: true,
              close_date: true,
              budget: true,
            },
          },
        },
      },
      // Include documents through DocumentsToContacts junction table
      documents: {
        include: {
          document: {
            select: {
              id: true,
              document_name: true,
              document_type: true,
              document_file_url: true,
              document_file_mimeType: true,
              createdAt: true,
              created_by: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
      },
      // Include FK relation name field
      contact_type: { select: { id: true, name: true } },
      // Include assigned account
      assigned_accounts: true,
      // Include assigned user (uses "assigned_contacts" relation)
      assigned_to_user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      // Include creator user (uses "created_contacts" relation)
      crate_by_user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });
  return data;
};
