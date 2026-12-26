"use server";
import { revalidatePath } from "next/cache";
import type { PluginContext, Role } from "@nextcrm/plugin-sdk";
import { getAppLocale } from "@/i18n/app-locale";
import { requireAuthenticated, AuthenticationError } from "@/lib/authz";
import { isUuidString } from "@/lib/authz/ids";
import { canUseInvoicePanels } from "@/lib/invoices/permissions";
import { prismadb } from "@/lib/prisma";
import { getPluginState } from "@/lib/plugins/state";
import { findPlugin, type RegisteredPlugin } from "@/lib/plugins/registry";
import { createPluginContext } from "@/lib/plugins/context";
import { writePluginLog } from "@/lib/plugins/log";

const isStringRecord = (v: unknown): v is Record<string, string> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");

/** Runs a plugin's page action (a button on a plugin page) for a caller whose role the action lists. */
export async function runPluginPageActionAction(pluginId: string, actionId: string, input: Record<string, string>): Promise<{ ok: boolean; message?: string; error?: string }> {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return { ok: false, error: "Unauthorized" };
    throw e;
  }
  if (!isStringRecord(input)) return { ok: false, error: "Invalid input" };
  const plugin = findPlugin(pluginId);
  const action = plugin?.definition.extensions.pageActions.find((a) => a.id === actionId);
  const state = await getPluginState(pluginId);
  if (!plugin || !action || state?.status !== "ENABLED") return { ok: false, error: "Not found" };
  // Partners never run a page action, even when a plugin lists the role.
  if (user.role === "partner" || !action.roles.includes(user.role)) return { ok: false, error: "Forbidden" };
  return runHandler(plugin, actionId, user, async (ctx) => {
    const message = await action.handler(ctx, { ...input });
    revalidatePath("/[locale]/(routes)/p/[pluginId]", "layout");
    return message;
  });
}

/** Runs a plugin's invoice action (a button on its invoice panel) for a caller who may add a payment to that invoice. */
export async function runPluginInvoiceActionAction(pluginId: string, actionId: string, invoiceId: string, input: Record<string, string>): Promise<{ ok: boolean; message?: string; error?: string }> {
  let user;
  try {
    user = await requireAuthenticated();
  } catch (e) {
    if (e instanceof AuthenticationError) return { ok: false, error: "Unauthorized" };
    throw e;
  }
  if (!isStringRecord(input)) return { ok: false, error: "Invalid input" };
  const plugin = findPlugin(pluginId);
  const action = plugin?.definition.extensions.invoiceActions.find((a) => a.id === actionId);
  const state = await getPluginState(pluginId);
  if (!plugin || !action || state?.status !== "ENABLED") return { ok: false, error: "Not found" };
  const invoice = isUuidString(invoiceId)
    ? await prismadb.invoices.findUnique({ where: { id: invoiceId }, select: { type: true, status: true, createdBy: true } })
    : null;
  if (!invoice || !canUseInvoicePanels(invoice, user)) return { ok: false, error: "Forbidden" };
  return runHandler(plugin, actionId, user, (ctx) => action.handler(ctx, invoiceId, { ...input }));
}

async function runHandler(plugin: RegisteredPlugin, actionId: string, user: { id: string; role: Role }, handler: (ctx: PluginContext) => Promise<string | void>) {
  const ctx = await createPluginContext({ plugin, actor: { type: "user", userId: user.id, role: user.role }, locale: await getAppLocale() });
  try {
    const message = await handler(ctx);
    return { ok: true, ...(message ? { message } : {}) };
  } catch (e) {
    writePluginLog(plugin.definition.id, "error", `Action ${actionId} failed: ${String(e)}`);
    return { ok: false, error: e instanceof Error ? e.message : "Failed" };
  }
}
