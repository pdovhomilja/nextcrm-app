"use server";
import { prismadb } from "@/lib/prisma";
import { countCampaignRecipients, countedSendsWhere } from "@/lib/campaigns/recipient-count";
import {
  requireAuthenticated,
  assertCanReadCampaign,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";

export const getCampaign = async (id: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }

  try {
    await assertCanReadCampaign(user, id);
  } catch (e) {
    if (e instanceof AuthorizationError) return null;
    throw e;
  }

  const campaign = await prismadb.crm_campaigns.findUnique({
    where: { id },
    include: {
      template: true,
      steps: {
        orderBy: { order: "asc" },
        include: {
          template: true,
          sends: {
            select: {
              status: true,
              opened_at: true,
              clicked_at: true,
              unsubscribed_at: true,
            },
          },
        },
      },
      target_lists: { include: { target_list: { select: { id: true, name: true } } } },
      sends: {
        where: countedSendsWhere(id),
        // Only what the page shows; the unsubscribe token stays on the server.
        select: {
          id: true,
          email: true,
          status: true,
          opened_at: true,
          clicked_at: true,
          unsubscribed_at: true,
          sent_at: true,
          target: { select: { first_name: true, last_name: true } },
        },
        orderBy: { sent_at: "desc" },
      },
    },
  });
  return campaign && { ...campaign, recipients: (await countCampaignRecipients(user, [id])).get(id) ?? 0 };
};
