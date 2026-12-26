import { prismadb } from "@/lib/prisma";
import {
  requireAuthenticated,
  assertCanReadLead,
  assertCanReadOpportunity,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";

export const getLead = async (leadId: string) => {
  // A malformed id is a missing record, not a query error.
  if (!isUuidString(leadId)) return null;

  let user;
  try {
    user = await requireAuthenticated({ partner: true });
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }

  try {
    await assertCanReadLead(user, leadId);
  } catch (e) {
    if (e instanceof AuthorizationError) return null;
    throw e;
  }

  const data = await prismadb.crm_Leads.findFirst({
    where: {
      id: leadId,
      deletedAt: null,
    },
    include: {
      // Include FK relation name fields
      lead_source: { select: { id: true, name: true } },
      lead_status: { select: { id: true, name: true } },
      lead_type:   { select: { id: true, name: true } },
      converted_opportunity: { select: { id: true, deletedAt: true } },
      // Include assigned user (uses "LeadAssignedTo" relation)
      assigned_to_user: {
        select: {
          id: true,
          name: true,
        },
      },
      // Include assigned accounts
      assigned_accounts: true,
      // Include documents through DocumentsToLeads junction table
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
    },
  });
  // The deal may belong to someone else than the lead: then its page is not found for this user.
  let canOpenDeal: boolean | undefined;
  if (data?.converted_opportunity) {
    try {
      await assertCanReadOpportunity(user, data.converted_opportunity.id);
      canOpenDeal = true;
    } catch (e) {
      if (!(e instanceof AuthorizationError)) throw e;
      canOpenDeal = false;
    }
  }
  return data && { ...data, canOpenDeal };
};
