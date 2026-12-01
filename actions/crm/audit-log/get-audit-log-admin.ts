"use server";
import { prismadb } from "@/lib/prisma";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";
import { withRestoredState } from "@/lib/audit-log-restored";

// Audit entity types that can be restored, and the model that holds each.
const RESTORABLE_MODELS: Record<string, string> = {
  account: "crm_Accounts",
  contact: "crm_Contacts",
  lead: "crm_Leads",
  opportunity: "crm_Opportunities",
  contract: "crm_Contracts",
  target: "crm_Targets",
  target_list: "crm_TargetLists",
  product: "crm_Products",
};

interface AuditLogAdminFilters {
  entityType?: string;
  action?: string;
  userId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
}

export const getAuditLogAdmin = async (filters: AuditLogAdminFilters = {}) => {
  try {
    await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) return { error: "Unauthorized" };
    if (e instanceof AuthorizationError) return { error: "Forbidden" };
    throw e;
  }

  const { entityType, action, userId, dateFrom, dateTo, page = 1 } = filters;
  const take = 50;
  const skip = (page - 1) * take;

  const where: Record<string, unknown> = {};
  if (entityType) where.entityType = entityType;
  if (action) where.action = action;
  if (userId) where.userId = userId;
  if (dateFrom || dateTo) {
    where.createdAt = {
      ...(dateFrom ? { gte: dateFrom } : {}),
      ...(dateTo ? { lte: dateTo } : {}),
    };
  }

  const [entries, total] = await Promise.all([
    (prismadb as any).crm_AuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      skip,
      include: {
        user: { select: { id: true, name: true, avatar: true } },
      },
    }),
    (prismadb as any).crm_AuditLog.count({ where }),
  ]);

  // A `deleted` row whose record is back reads "Restored", not Restore (crm#629).
  const deleted = entries.filter((e: { action: string }) => e.action === "deleted");
  const restoredRows = deleted.length
    ? await (prismadb as any).crm_AuditLog.findMany({
        where: {
          action: "restored",
          entityType: { in: Array.from(new Set(deleted.map((e: { entityType: string }) => e.entityType))) },
          entityId: { in: deleted.map((e: { entityId: string }) => e.entityId) },
        },
        select: {
          entityType: true,
          entityId: true,
          createdAt: true,
          user: { select: { name: true } },
        },
      })
    : [];
  const liveKeys = new Set<string>();
  for (const [entityType, model] of Object.entries(RESTORABLE_MODELS)) {
    const ids = deleted
      .filter((e: { entityType: string }) => e.entityType === entityType)
      .map((e: { entityId: string }) => e.entityId);
    if (!ids.length) continue;
    const live = await (prismadb as any)[model].findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true },
    });
    for (const row of live) liveKeys.add(`${entityType}:${row.id}`);
  }

  return {
    data: withRestoredState<any>(entries, restoredRows, liveKeys),
    total,
    page,
    totalPages: Math.ceil(total / take),
  };
};
