"use server";
import { prismadb } from "@/lib/prisma";
import InviteUserEmail from "@/emails/InviteUser";
import resendHelper from "@/lib/resend";
import { deliver } from "@/lib/deliver";
import { revalidatePath } from "next/cache";
import { writeAuditLog } from "@/lib/audit-log";
import { emailTranslator } from "@/lib/email-i18n";
import { Language, type Users } from "@prisma/client";
import type en from "@/locales/en.json";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";

type InviteError = keyof typeof en.AdminPage.inviteForm.errors;

export const inviteUser = async (data: {
  name: string;
  email: string;
  language: string;
}): Promise<{ data: Pick<Users, "id">; error?: undefined } | { error: InviteError }> => {
  let actor;
  try {
    actor = await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) return { error: "unauthorized" };
    if (e instanceof AuthorizationError) return { error: "forbidden" };
    throw e;
  }

  const inviter = await prismadb.users.findUnique({
    where: { id: actor.id },
    select: { name: true },
  });

  const { name, email, language } = data;

  if (!name || !email || !language) {
    return { error: "required" };
  }

  try {
    await resendHelper();
  } catch {
    // Not the error's text: it can quote a malformed API key.
    return { error: "notConfigured" };
  }

  const checkexisting = await prismadb.users.findFirst({
    where: { email },
  });

  if (checkexisting) {
    return { error: "exists" };
  }

  try {
    const user = await prismadb.users.create({
      data: {
        name,
        email,
        userStatus: "ACTIVE",
        userLanguage: language as Language,
        role: "user",
      },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
        role: true,
        userLanguage: true,
        userStatus: true,
        lastLoginAt: true,
      },
    });

    if (!user) {
      return { error: "failed" };
    }

    // Record who invited the user when the account is created, so an invited
    // user can be told apart from one who signed up. Written before the email,
    // because the user exists whether or not the email goes out.
    await writeAuditLog({
      entityType: "user",
      entityId: user.id,
      action: "created",
      changes: [{ field: "invitedBy", old: null, new: actor.id }],
      userId: actor.id,
    });

    const result = await deliver("INVITE_USER", {
      from: `${process.env.NEXT_PUBLIC_APP_NAME} <${process.env.EMAIL_FROM}>`,
      to: user.email,
      subject: emailTranslator(language).t("inviteUser.subject", { app: process.env.NEXT_PUBLIC_APP_NAME ?? "" }),
      react: InviteUserEmail({
        invitedByUsername: inviter?.name || "admin",
        username: user.name!,
        userLanguage: language,
      }),
    });

    revalidatePath("/[locale]/(routes)/admin", "page");
    if (!result.sent) return { error: "notDelivered" };
    return { data: user };
  } catch (error) {
    console.log("[INVITE_USER]", error);
    return { error: "failed" };
  }
};
