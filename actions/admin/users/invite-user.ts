"use server";
import { prismadb } from "@/lib/prisma";
import InviteUserEmail from "@/emails/InviteUser";
import resendHelper from "@/lib/resend";
import { revalidatePath } from "next/cache";
import { writeAuditLog } from "@/lib/audit-log";
import { Language } from "@prisma/client";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";

export const inviteUser = async (data: {
  name: string;
  email: string;
  language: string;
}) => {
  let actor;
  try {
    actor = await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) return { error: "Unauthorized" };
    if (e instanceof AuthorizationError) return { error: "Forbidden" };
    throw e;
  }

  const inviter = await prismadb.users.findUnique({
    where: { id: actor.id },
    select: { name: true },
  });

  const { name, email, language } = data;

  if (!name || !email || !language) {
    return { error: "Name, Email, and Language is required!" };
  }

  let resend;
  try {
    resend = await resendHelper();
  } catch {
    // Not the error's text: it can quote a malformed API key.
    return { error: "Resend API key is not configured" };
  }

  const checkexisting = await prismadb.users.findFirst({
    where: { email },
  });

  if (checkexisting) {
    return { error: "User already exists!" };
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
      return { error: "User not created" };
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

    const { error: refused } = await resend.emails.send({
      from: `${process.env.NEXT_PUBLIC_APP_NAME} <${process.env.EMAIL_FROM}>`,
      to: user.email,
      subject: `You have been invited to ${process.env.NEXT_PUBLIC_APP_NAME}`,
      react: InviteUserEmail({
        invitedByUsername: inviter?.name || "admin",
        username: user.name!,
        userLanguage: language,
      }),
    });

    revalidatePath("/[locale]/(routes)/admin", "page");
    // Resend answers a refused message with an error; it does not throw.
    if (refused) {
      console.log("[INVITE_USER]", refused.name, refused.message);
      return { error: "The user was created, but the invitation email was not delivered. Check the Resend settings." };
    }
    return { data: user };
  } catch (error) {
    console.log("[INVITE_USER]", error);
    return { error: "Failed to invite user" };
  }
};
