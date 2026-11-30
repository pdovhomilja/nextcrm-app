import { z } from "zod";
import { prismadb } from "@/lib/prisma";
import type { AuthzUser } from "@/lib/authz";
import { contractReadScopeWhere } from "@/lib/authz/scopes/crm";
import { createContract, deleteContract, updateContract } from "@/lib/crm/contracts/service";
import { ContractError } from "@/lib/crm/contracts/types";
import {
  paginationSchema,
  paginationArgs,
  listResponse,
  itemResponse,
  notFound,
} from "../helpers";

// Reads use the server actions' scope (contractReadScopeWhere) and writes run in
// lib/crm/contracts/service.ts, as the actions do: a user reaches the contracts
// assigned to or created by them, a manager or admin all of them. A denied,
// missing or soft-deleted contract, an account outside the scope or an assignee
// who is not an active user is NOT_FOUND (no existence oracle).
async function mapErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ContractError) notFound("Contract");
    throw e;
  }
}

const lineItemSchema = z.object({
  productId: z.string().uuid().optional(),
  name: z.string().min(1),
  sku: z.string().optional(),
  description: z.string().optional(),
  quantity: z.number().int().min(1).default(1),
  unit_price: z.number().min(0),
  discount_type: z.enum(["PERCENTAGE", "FIXED"]).default("PERCENTAGE"),
  discount_value: z.number().min(0).default(0),
  line_total: z.number().min(0),
  currency: z.string().length(3),
  sort_order: z.number().int().default(0),
});

export const crmContractTools = [
  {
    name: "crm_list_contracts",
    description: "List CRM contracts visible to the authenticated user",
    schema: z.object({
      status: z.enum(["NOTSTARTED", "INPROGRESS", "SIGNED"]).optional(),
      account: z.string().uuid().optional(),
      ...paginationSchema,
    }),
    async handler(
      args: { status?: string; account?: string; limit: number; offset: number },
      _userId: string,
      user: AuthzUser
    ) {
      const where = {
        ...contractReadScopeWhere(user),
        ...(args.status && { status: args.status as any }),
        ...(args.account && { account: args.account }),
      };
      const [data, total] = await Promise.all([
        prismadb.crm_Contracts.findMany({
          where,
          ...paginationArgs(args),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          include: { lineItems: true, assigned_account: { select: { id: true, name: true } } },
        }),
        prismadb.crm_Contracts.count({ where }),
      ]);
      return listResponse(data, total, args.offset);
    },
  },
  {
    name: "crm_get_contract",
    description: "Get a single CRM contract by ID with line items",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string, user: AuthzUser) {
      const contract = await prismadb.crm_Contracts.findFirst({
        where: { id: args.id, ...contractReadScopeWhere(user) },
        include: {
          lineItems: { orderBy: { sort_order: "asc" } },
          assigned_account: { select: { id: true, name: true } },
        },
      });
      if (!contract) notFound("Contract");
      return itemResponse(contract);
    },
  },
  {
    name: "crm_create_contract",
    description: "Create a new CRM contract with optional line items",
    schema: z.object({
      title: z.string().min(1),
      value: z.number().min(0),
      description: z.string().optional(),
      account: z.string().uuid().optional(),
      assigned_to: z.string().uuid().optional(),
      startDate: z.string().datetime().optional(),
      endDate: z.string().datetime().optional(),
      type: z.string().optional(),
      currency: z.string().length(3).optional(),
      lineItems: z.array(lineItemSchema).optional(),
    }),
    async handler(
      args: {
        title: string;
        value: number;
        description?: string;
        account?: string;
        assigned_to?: string;
        startDate?: string;
        endDate?: string;
        type?: string;
        currency?: string;
        lineItems?: z.infer<typeof lineItemSchema>[];
      },
      _userId: string,
      user: AuthzUser
    ) {
      const { lineItems, startDate, endDate, ...contractData } = args;
      const input = {
        ...contractData,
        ...(startDate && { startDate: new Date(startDate) }),
        ...(endDate && { endDate: new Date(endDate) }),
      };
      const contract = await mapErrors(() => createContract(user, input, lineItems));
      return itemResponse(contract);
    },
  },
  {
    name: "crm_update_contract",
    description:
      "Update an existing CRM contract by ID (does not modify line items — use separate operations)",
    schema: z.object({
      id: z.string().uuid(),
      title: z.string().min(1).optional(),
      value: z.number().min(0).optional(),
      description: z.string().optional(),
      account: z.string().uuid().optional(),
      assigned_to: z.string().uuid().optional(),
      startDate: z.string().datetime().optional(),
      endDate: z.string().datetime().optional(),
      status: z.enum(["NOTSTARTED", "INPROGRESS", "SIGNED"]).optional(),
      type: z.string().optional(),
      currency: z.string().length(3).optional(),
    }),
    async handler(
      args: {
        id: string;
        title?: string;
        value?: number;
        description?: string;
        account?: string;
        assigned_to?: string;
        startDate?: string;
        endDate?: string;
        status?: "NOTSTARTED" | "INPROGRESS" | "SIGNED";
        type?: string;
        currency?: string;
      },
      _userId: string,
      user: AuthzUser
    ) {
      const { id, startDate, endDate, ...rest } = args;
      const input = {
        ...rest,
        ...(startDate !== undefined && { startDate: new Date(startDate) }),
        ...(endDate !== undefined && { endDate: new Date(endDate) }),
      };
      const contract = await mapErrors(() => updateContract(user, id, input));
      return itemResponse(contract);
    },
  },
  {
    name: "crm_delete_contract",
    description: "Soft-delete a CRM contract (sets deletedAt timestamp)",
    schema: z.object({ id: z.string().uuid() }),
    async handler(args: { id: string }, _userId: string, user: AuthzUser) {
      const contract = await mapErrors(() => deleteContract(user, args.id));
      return itemResponse({ id: contract.id, status: "DELETED" });
    },
  },
];
