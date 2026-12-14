import { z } from "zod";
import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz";
import { targetListReadScopeWhere } from "@/lib/authz/scopes/crm";
import { CampaignLockedError } from "@/lib/campaigns/approval-lock";
import * as svc from "@/lib/crm/target-lists/service";
import { TargetListError } from "@/lib/crm/target-lists/types";
import {
  paginationSchema,
  paginationArgs,
  listResponse,
  itemResponse,
  notFound,
  conflict,
} from "../helpers";

// Object-level authorization (GHSA-q96c-2vj9-8v7f): a `user` reaches only
// target lists they created; managers and admins reach all. Reads use
// targetListReadScopeWhere and writes run in lib/crm/target-lists/service.ts,
// as the actions do. A denied, missing or soft-deleted list is NOT_FOUND (no
// existence oracle); a locked campaign is CONFLICT.
async function mapErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TargetListError) notFound("TargetList");
    if (e instanceof CampaignLockedError) conflict(e.message);
    throw e;
  }
}

// An archived target stays in its lists, for a restore, but is not shown or counted.
const LIVE_TARGETS = { where: { target: { deletedAt: null } } };

export const crmTargetListTools = [
  {
    name: "crm_list_target_lists",
    description: "List target lists the caller is allowed to see",
    schema: z.object({ ...paginationSchema }),
    async handler(args: { limit: number; offset: number }, _userId: string, user: AuthzUser) {
      const where = targetListReadScopeWhere(user);
      const [data, total] = await Promise.all([
        prismadb.crm_TargetLists.findMany({
          where,
          ...paginationArgs(args),
          orderBy: [{ created_on: "desc" }, { id: "desc" }],
          include: { _count: { select: { targets: LIVE_TARGETS } } },
        }),
        prismadb.crm_TargetLists.count({ where }),
      ]);
      return listResponse(data, total, args.offset);
    },
  },
  {
    name: "crm_get_target_list",
    description: "Get a target list by ID with its members",
    schema: z.object({
      id: z.string().uuid(),
      ...paginationSchema,
    }),
    async handler(
      args: { id: string; limit: number; offset: number },
      _userId: string,
      user: AuthzUser
    ) {
      const tl = await prismadb.crm_TargetLists.findFirst({
        where: { id: args.id, ...targetListReadScopeWhere(user) },
        include: {
          targets: {
            ...LIVE_TARGETS,
            ...paginationArgs(args),
            orderBy: { target_id: "asc" },
            include: { target: true },
          },
          _count: { select: { targets: LIVE_TARGETS } },
        },
      });
      if (!tl) notFound("TargetList");
      return itemResponse(tl);
    },
  },
  {
    name: "crm_create_target_list",
    description: "Create a new target list",
    schema: z.object({
      name: z.string().min(1),
      description: z.string().optional(),
    }),
    async handler(args: { name: string; description?: string }, _userId: string, user: AuthzUser) {
      const tl = await mapErrors(() => svc.createTargetList(user, args));
      return itemResponse(tl);
    },
  },
  {
    name: "crm_update_target_list",
    description: "Update a target list by ID",
    schema: z.object({
      id: z.string().uuid(),
      name: z.string().min(1).optional(),
      description: z.string().optional(),
    }),
    async handler(
      args: { id: string; name?: string; description?: string },
      _userId: string,
      user: AuthzUser
    ) {
      const { id, ...updateData } = args;
      const tl = await mapErrors(() => svc.updateTargetList(user, id, updateData));
      return itemResponse(tl);
    },
  },
  {
    name: "crm_delete_target_list",
    description: "Soft-delete a target list (sets deletedAt timestamp)",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string, user: AuthzUser) {
      const tl = await mapErrors(() => svc.deleteTargetList(user, args.id));
      return itemResponse({ id: tl.id, deletedAt: tl.deletedAt });
    },
  },
  {
    name: "crm_add_to_target_list",
    description: "Add one or more targets to a target list",
    schema: z.object({
      target_list_id: z.string().uuid(),
      target_ids: z.array(z.string().uuid()).min(1).max(100),
    }),
    async handler(
      args: { target_list_id: string; target_ids: string[] },
      _userId: string,
      user: AuthzUser
    ) {
      // Only attach targets the caller can access (same as the addTargetsToList action).
      const { targetIds } = await mapErrors(() => svc.addTargetsToList(user, args.target_list_id, args.target_ids));
      return itemResponse({
        target_list_id: args.target_list_id,
        added: targetIds.length,
      });
    },
  },
  {
    name: "crm_remove_from_target_list",
    description: "Remove one or more targets from a target list",
    schema: z.object({
      target_list_id: z.string().uuid(),
      target_ids: z.array(z.string().uuid()).min(1).max(100),
    }),
    async handler(
      args: { target_list_id: string; target_ids: string[] },
      _userId: string,
      user: AuthzUser
    ) {
      await mapErrors(() => svc.removeTargetsFromList(user, args.target_list_id, args.target_ids));
      return itemResponse({
        target_list_id: args.target_list_id,
        removed: args.target_ids.length,
      });
    },
  },
];
