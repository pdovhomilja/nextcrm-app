"use server";
import { prismadb } from "@/lib/prisma";
import {
  requireAuthenticated,
  assertCanReadContract,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";

export const getContract = async (contractId: string) => {
  // A malformed id is a missing record, not a query error.
  if (!isUuidString(contractId)) return null;

  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return null;
    throw e;
  }

  try {
    await assertCanReadContract(user, contractId);
  } catch (e) {
    if (e instanceof AuthorizationError) return null;
    throw e;
  }

  return prismadb.crm_Contracts.findUnique({
    where: { id: contractId, deletedAt: null },
    include: {
      assigned_account: { select: { id: true, name: true } },
      assigned_to_user: { select: { id: true, name: true } },
      lineItems: {
        include: {
          product: {
            select: { id: true, name: true, status: true },
          },
        },
        orderBy: { sort_order: "asc" },
      },
    },
  });
};
