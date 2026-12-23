"use server";

import { z } from "zod";
import { prismadb as prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { requireRole, AuthenticationError, AuthorizationError } from "@/lib/authz";
import { automationOfStage } from "@/lib/crm/stage-kind";
import { STAGE_KINDS, type StageKind } from "@/lib/crm/stage-kinds";

async function ensureAdmin(): Promise<{ error: string } | null> {
  try {
    await requireRole(["admin"]);
    return null;
  } catch (e) {
    if (e instanceof AuthenticationError) return { error: "Unauthorized" };
    if (e instanceof AuthorizationError) return { error: "Forbidden" };
    throw e;
  }
}

export type CrmConfigType =
  | "industry"
  | "contactType"
  | "leadSource"
  | "leadStatus"
  | "leadType"
  | "opportunityType"
  | "salesStage";

export type ConfigValue = {
  id: string;
  name: string;
  usageCount: number;
  /** Automation trigger — populated for salesStage rows only. */
  stageKind?: string | null;
  /** Percentage the sales forecast weights a deal in this stage by, null when not set. salesStage rows only. */
  probability?: number | null;
};

const nameSchema = z.string().trim().min(1, "Name is required").max(100, "Max 100 characters");
const stageKindSchema = z.enum(STAGE_KINDS).nullable().optional();
const probabilitySchema = z.number().int().min(0).max(100).nullable();

// model: the table of the values; records + field: the records that use them
const configMap = {
  industry:        { model: "crm_Industry_Type",              countRelation: "accounts",                           records: "crm_Accounts",      field: "industry" },
  contactType:     { model: "crm_Contact_Types",              countRelation: "contacts",                           records: "crm_Contacts",      field: "contact_type_id" },
  leadSource:      { model: "crm_Lead_Sources",               countRelation: "leads",                              records: "crm_Leads",         field: "lead_source_id" },
  leadStatus:      { model: "crm_Lead_Statuses",              countRelation: "leads",                              records: "crm_Leads",         field: "lead_status_id" },
  leadType:        { model: "crm_Lead_Types",                 countRelation: "leads",                              records: "crm_Leads",         field: "lead_type_id" },
  opportunityType: { model: "crm_Opportunities_Type",         countRelation: "assigned_opportunities",             records: "crm_Opportunities", field: "type" },
  salesStage:      { model: "crm_Opportunities_Sales_Stages", countRelation: "assigned_opportunities_sales_stage", records: "crm_Opportunities", field: "sales_stage" },
} as const;

export async function getConfigValues(configType: CrmConfigType): Promise<ConfigValue[]> {
  const denied = await ensureAdmin();
  if (denied) throw new Error(denied.error);
  const { model, countRelation } = configMap[configType];
  const rows = await (prisma as any)[model].findMany({
    include: { _count: { select: { [countRelation]: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    usageCount: r._count[countRelation] ?? 0,
    ...(configType === "salesStage" ? { stageKind: r.stage_kind ?? null, probability: r.probability ?? null } : {}),
  }));
}

export async function createConfigValue(
  configType: CrmConfigType,
  name: string,
  stageKind?: StageKind | null,
  probability?: number | null
): Promise<void> {
  const denied = await ensureAdmin();
  if (denied) throw new Error(denied.error);
  const parsed = nameSchema.parse(name);
  const { model } = configMap[configType];
  const data: Record<string, unknown> = { name: parsed, v: 0 };
  if (configType === "salesStage" && stageKind !== undefined) {
    data.stage_kind = stageKindSchema.parse(stageKind) ?? null;
  }
  if (configType === "salesStage" && probability !== undefined) {
    data.probability = probabilitySchema.parse(probability);
  }
  await (prisma as any)[model].create({ data });
  revalidatePath("/", "layout");
}

export async function updateConfigValue(
  configType: CrmConfigType,
  id: string,
  name: string,
  stageKind?: StageKind | null,
  probability?: number | null
): Promise<void> {
  const denied = await ensureAdmin();
  if (denied) throw new Error(denied.error);
  const parsed = nameSchema.parse(name);
  const { model } = configMap[configType];
  const data: Record<string, unknown> = { name: parsed };
  if (configType === "salesStage" && stageKind !== undefined) {
    data.stage_kind = stageKindSchema.parse(stageKind) ?? null;
  }
  if (configType === "salesStage" && probability !== undefined) {
    data.probability = probabilitySchema.parse(probability);
  }
  await (prisma as any)[model].update({ where: { id }, data });
  revalidatePath("/", "layout");
}

/** Deletes a value; its records, archived ones too, move to the replacement. Returns why it was refused, as a message key. */
export async function deleteConfigValue(
  configType: CrmConfigType,
  id: string,
  replacementId?: string
): Promise<{ error?: "lastValue" | "replacementRequired" | "replacementOtherTrigger" }> {
  const denied = await ensureAdmin();
  if (denied) throw new Error(denied.error);
  if (replacementId !== undefined && replacementId === id) {
    throw new Error("replacementId must differ from id");
  }

  const { model, records, field } = configMap[configType];

  // Serializable: a record that gets the value meanwhile, or another delete, makes this one fail
  const result = await prisma.$transaction(async (client) => {
    const tx = client as any;
    if ((await tx[model].count()) <= 1) return { error: "lastValue" as const };

    if ((await tx[records].count({ where: { [field]: id } })) > 0) {
      if (!replacementId) return { error: "replacementRequired" as const };
      if (configType === "salesStage") {
        const from = await tx[model].findUniqueOrThrow({ where: { id } });
        const to = await tx[model].findUniqueOrThrow({ where: { id: replacementId } });
        if (automationOfStage(from) !== automationOfStage(to)) return { error: "replacementOtherTrigger" as const };
      }
      await tx[records].updateMany({ where: { [field]: id }, data: { [field]: replacementId } });
    }
    await tx[model].delete({ where: { id } });
    return {};
  }, { isolationLevel: "Serializable", timeout: 60_000 });

  if (!result.error) revalidatePath("/", "layout");
  return result;
}
