"use server";
import { prismadb } from "@/lib/prisma";
import { countCampaignRecipients } from "@/lib/campaigns/recipient-count";
import {
  requireAuthenticated,
  campaignReadScopeWhere,
  AuthenticationError,
} from "@/lib/authz";

export const getCampaigns = async (filters?: { status?: string; search?: string }) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return [];
    throw e;
  }

  const campaigns = await prismadb.crm_campaigns.findMany({
    where: {
      ...campaignReadScopeWhere(user),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.search ? { name: { contains: filters.search, mode: "insensitive" } } : {}),
    },
    orderBy: { created_on: "desc" },
    include: {
      template: { select: { name: true } },
      created_by_user: { select: { name: true } },
    },
  });
  const recipients = await countCampaignRecipients(user, campaigns.map((c) => c.id));
  return campaigns.map((c) => ({ ...c, recipients: recipients.get(c.id) ?? 0 }));
};
