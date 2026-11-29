import { z } from "zod";
import { prismadb } from "@/lib/prisma";
import {
  paginationSchema,
  paginationArgs,
  listResponse,
  itemResponse,
  ilike,
  notFound,
  conflict,
} from "../helpers";
import { CampaignLockedError } from "@/lib/campaigns/approval-lock";
import type { AuthzUser } from "@/lib/authz";
import { targetReadScopeWhere } from "@/lib/authz/scopes/crm";
import { createTarget, deleteTarget, updateTarget } from "@/lib/crm/targets/service";
import { TargetError } from "@/lib/crm/targets/types";

// Reads use the server actions' scope (targetReadScopeWhere) and writes run in
// lib/crm/targets/service.ts, as the actions do: a user reaches the targets they
// created, a manager or admin all of them. A denied, missing or soft-deleted
// target is NOT_FOUND (no existence oracle); a locked campaign is CONFLICT.
async function mapErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TargetError) notFound("Target");
    if (e instanceof CampaignLockedError) conflict(e.message);
    throw e;
  }
}

export const crmTargetTools = [
  {
    name: "crm_list_targets",
    description: "List CRM targets the caller is allowed to see",
    schema: z.object({ ...paginationSchema }),
    async handler(args: { limit: number; offset: number }, _userId: string, user: AuthzUser) {
      const where = targetReadScopeWhere(user);
      const [data, total] = await Promise.all([
        prismadb.crm_Targets.findMany({
          where,
          ...paginationArgs(args),
          orderBy: [{ created_on: "desc" }, { id: "desc" }],
        }),
        prismadb.crm_Targets.count({ where }),
      ]);
      return listResponse(data, total, args.offset);
    },
  },
  {
    name: "crm_get_target",
    description: "Get a single CRM target by ID",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string, user: AuthzUser) {
      const target = await prismadb.crm_Targets.findFirst({
        where: { id: args.id, ...targetReadScopeWhere(user) },
      });
      if (!target) notFound("Target");
      return itemResponse(target);
    },
  },
  {
    name: "crm_search_targets",
    description: "Search targets by name, email, or company (substring match)",
    schema: z.object({ query: z.string().min(1), ...paginationSchema }),
    async handler(
      args: { query: string; limit: number; offset: number },
      _userId: string,
      user: AuthzUser
    ) {
      const where = {
        AND: [targetReadScopeWhere(user)],
        OR: [
          ilike("first_name", args.query),
          ilike("last_name", args.query),
          ilike("email", args.query),
          ilike("company", args.query),
        ],
      };
      const [data, total] = await Promise.all([
        prismadb.crm_Targets.findMany({
          where,
          ...paginationArgs(args),
          orderBy: [{ created_on: "desc" }, { id: "desc" }],
        }),
        prismadb.crm_Targets.count({ where }),
      ]);
      return listResponse(data, total, args.offset);
    },
  },
  {
    name: "crm_create_target",
    description: "Create a new CRM target",
    schema: z.object({
      first_name: z.string().min(1).optional(),
      last_name: z.string().min(1),
      email: z.string().email().optional(),
      mobile_phone: z.string().optional(),
      office_phone: z.string().optional(),
      company: z.string().optional(),
      position: z.string().optional(),
    }),
    async handler(
      args: {
        first_name?: string;
        last_name: string;
        email?: string;
        mobile_phone?: string;
        office_phone?: string;
        company?: string;
        position?: string;
      },
      _userId: string,
      user: AuthzUser
    ) {
      const target = await mapErrors(() => createTarget(user, args));
      return itemResponse(target);
    },
  },
  {
    name: "crm_update_target",
    description: "Update an existing CRM target by ID",
    schema: z.object({
      id: z.string().uuid(),
      first_name: z.string().min(1).optional(),
      last_name: z.string().min(1).optional(),
      email: z.string().email().optional(),
      mobile_phone: z.string().optional(),
      office_phone: z.string().optional(),
      company: z.string().optional(),
      position: z.string().optional(),
    }),
    async handler(
      args: {
        id: string;
        first_name?: string;
        last_name?: string;
        email?: string;
        mobile_phone?: string;
        office_phone?: string;
        company?: string;
        position?: string;
      },
      _userId: string,
      user: AuthzUser
    ) {
      const { id, ...updateData } = args;
      const target = await mapErrors(() => updateTarget(user, id, updateData));
      return itemResponse(target);
    },
  },
  {
    name: "crm_delete_target",
    description: "Soft-delete a CRM target by ID (sets deletedAt timestamp)",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string, user: AuthzUser) {
      const target = await mapErrors(() => deleteTarget(user, args.id));
      return itemResponse({ id: target.id, deletedAt: target.deletedAt });
    },
  },
];
