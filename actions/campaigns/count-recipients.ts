"use server";
import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, targetListReadScopeWhere, AuthenticationError } from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";
import { countListRecipients } from "@/lib/campaigns/recipient-count";

/** How many people a campaign to these target lists would mail now. Lists the caller cannot see count as empty. */
export const countRecipients = async (targetListIds: string[]): Promise<number> => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return 0;
    throw e;
  }
  if (!Array.isArray(targetListIds) || !targetListIds.every(isUuidString)) return 0;

  const lists = await prismadb.crm_TargetLists.findMany({
    where: { AND: [{ id: { in: targetListIds } }, targetListReadScopeWhere(user)] },
    select: { id: true },
  });
  return countListRecipients(user, lists.map((l) => l.id));
};
