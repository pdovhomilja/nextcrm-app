"use server";
import { prismadb } from "@/lib/prisma";
import { campaignsSeenBy, campaignStatusWhere } from "@/lib/campaigns/recipient-count";
import { isManagerOrAdmin } from "@/lib/authz/roles";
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
      ...(filters?.status ? campaignStatusWhere(isManagerOrAdmin(user), filters.status) : {}),
      ...(filters?.search ? { name: { contains: filters.search, mode: "insensitive" } } : {}),
    },
    orderBy: { created_on: "desc" },
    include: {
      template: { select: { name: true } },
      created_by_user: { select: { name: true } },
    },
  });
  return campaignsSeenBy(user, campaigns);
};
