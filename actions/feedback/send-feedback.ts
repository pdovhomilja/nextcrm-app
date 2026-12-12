"use server";
import { getSession } from "@/lib/auth-server";
import resendHelper from "@/lib/resend";
import { prismadb } from "@/lib/prisma";
import type en from "@/locales/en.json";

type FeedbackError = keyof typeof en.AppShell.feedback.errors;

// Not the whole error: its text can quote a malformed API key.
const logError = (error: unknown) =>
  console.log("[FEEDBACK_SEND]", error instanceof Error ? error.name : "unknown error");

export async function sendFeedback(data: {
  feedback: string;
}): Promise<{ success: true; error?: undefined } | { error: FeedbackError }> {
  const session = await getSession();
  if (!session) return { error: "unauthorized" };

  const { feedback } = data;
  if (!feedback) return { error: "required" };

  const admins = await prismadb.users.findMany({
    where: { role: "admin", userStatus: "ACTIVE" },
    select: { email: true },
  });
  const recipients = admins.map((a) => a.email).filter(Boolean);
  if (recipients.length === 0)
    return { error: "noAdmin" };

  let resend;
  try {
    resend = await resendHelper();
  } catch (error) {
    logError(error);
    return { error: "notConfigured" };
  }

  try {
    await resend.emails.send({
      from:
        process.env.NEXT_PUBLIC_APP_NAME + " <" + process.env.EMAIL_FROM + ">",
      to: recipients,
      subject: "New Feedback from: " + process.env.NEXT_PUBLIC_APP_URL,
      text: feedback,
    });
    return { success: true };
  } catch (error) {
    logError(error);
    return { error: "failed" };
  }
}
