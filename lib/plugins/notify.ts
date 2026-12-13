import type { NotifyInput } from "@nextcrm/plugin-sdk";
import { prismaBase } from "@/lib/prisma-base";
import { deliver } from "@/lib/deliver";
import { mapLegacyRole } from "@/lib/authz/roles";
import { writePluginLog } from "./log";

export async function sendPluginNotification(pluginId: string, input: NotifyInput): Promise<void> {
  const users = await prismaBase.users.findMany({ where: { userStatus: "ACTIVE" }, select: { id: true, email: true, role: true } });
  const roles = new Set<string>(input.roles ?? []);
  const ids = new Set(input.userIds ?? []);
  const to = users
    .filter((u) => u.email && (ids.has(u.id) || roles.has(mapLegacyRole(u.role))))
    .map((u) => u.email);
  if (!to.length) return;
  // One message per recipient: recipients must not see each other's addresses.
  const failed: string[] = [];
  for (const email of to) {
    const failure = await deliver(`PLUGIN ${pluginId}`, {
      from: `${process.env.NEXT_PUBLIC_APP_NAME} <${process.env.EMAIL_FROM}>`,
      to: email,
      subject: input.subject,
      text: input.text,
    });
    if (failure === "not_configured") throw new Error("Resend API key is not configured");
    if (failure) failed.push(`${email}: ${failure}`);
  }
  if (!failed.length) return;
  const message = `Email "${input.subject}" not sent to ${failed.join("; ")}`;
  // Callers and Inngest retry after a throw, so throw only when nobody was mailed: a retry must not mail the others twice.
  if (failed.length === to.length) throw new Error(message);
  writePluginLog(pluginId, "warn", message);
}
