import { cache } from "react";
import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";

export const getProduct = cache(async (id: string) => {
  // A malformed id is a missing record, not a query error.
  if (!isUuidString(id)) return null;

  try {
    await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  const product = await prismadb.crm_Products.findUnique({
    // An archived product is not shown as live: its page shows the archived view instead.
    where: { id, deletedAt: null },
    include: {
      category: true,
      created_by_user: { select: { id: true, name: true } },
      accountProducts: {
        include: { account: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  return product;
});
