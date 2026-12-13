"use server";
import { prismadb } from "@/lib/prisma";
import { countCampaignRecipients, NOT_SKIPPED } from "@/lib/campaigns/recipient-count";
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
      _count: { select: { sends: { where: NOT_SKIPPED } } },
    },
  });
  // A campaign that is over is the number of its sends.
  const over = (status: string | null) => status === "sent" || status === "no_recipients";
  return Promise.all(
    campaigns.map(async (c) => ({ ...c, recipients: over(c.status) ? c._count.sends : await countCampaignRecipients(user, c) }))
  );
};
