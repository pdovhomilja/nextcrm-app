"use server";
import { render } from "@react-email/render";

import { SendMailToAll } from "./schema";
import { InputType, ReturnType } from "./types";

import { prismadb } from "@/lib/prisma";
import { getResendApiKey } from "@/lib/resend";
import { deliver } from "@/lib/deliver";
import { createSafeAction } from "@/lib/create-safe-action";
import MessageToAllUsers from "@/emails/admin/MessageToAllUser";
import sendEmail from "@/lib/sendmail";
import {
  requireRole,
  AuthenticationError,
  AuthorizationError,
} from "@/lib/authz";

const handler = async (data: InputType): Promise<ReturnType> => {
  try {
    await requireRole(["admin"]);
  } catch (e) {
    if (e instanceof AuthenticationError) {
      return { error: "You must be authenticated." };
    }
    if (e instanceof AuthorizationError) {
      return { error: "You are not authorized to perform this action." };
    }
    throw e;
  }

  const { title, message } = data;

  if (!title || !message) {
    return {
      error: "Title and message are required.",
    };
  }

  let total: number;
  let failed = 0;
  try {
    // One channel per message: Resend when a key is configured (env or DB),
    // otherwise SMTP.
    const useResend = !!(await getResendApiKey());

    const users = await prismadb.users.findMany({
      where: { userStatus: "ACTIVE" },
    });

    total = users.length;

    //For each user, send mail
    for (const user of users) {
      if (!useResend) {
        const emailHtml = render(
          MessageToAllUsers({
            title: title,
            message: message,
            username: user?.name!,
          })
        );

        //send via sendmail
        const sent = await sendEmail({
          from: process.env.EMAIL_FROM as string,
          to: user.email,
          subject: title,
          text: message,
          html: await emailHtml,
        });
        if (!sent) failed++;
        continue;
      }

      //send via Resend.com
      const result = await deliver("SEND_MAIL_TO_ALL", {
        from:
          process.env.NEXT_PUBLIC_APP_NAME +
          " <" +
          process.env.EMAIL_FROM +
          ">",
        to: user?.email!,
        subject: title,
        text: message, // Add this line to fix the types issue
        react: MessageToAllUsers({
          title: title,
          message: message,
          username: user?.name!,
        }),
      });
      if (!result.sent) failed++;
    }
  } catch (error) {
    console.log(error);
    return {
      error: "Failed to send mail to all users.",
    };
  }

  return { data: { title: title, message: message, total, failed } };
};

export const sendMailToAll = createSafeAction(SendMailToAll, handler);
