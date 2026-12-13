import { prismadb } from "@/lib/prisma";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { canRestoreProduct } from "@/lib/crm/products/service";
import { findArchivedRecord } from "@/lib/crm/archived-record";

// The archived product behind the product page's "not found", for a user restoreProduct allows; else null.
export const getArchivedProduct = async (productId: string) => {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }
  return findArchivedRecord(user, productId, {
    canRestore: canRestoreProduct,
    load: (id) =>
      prismadb.crm_Products.findUnique({
        where: { id },
        include: { category: { select: { name: true } } },
      }),
  });
};
