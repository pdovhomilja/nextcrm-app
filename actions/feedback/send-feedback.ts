"use server";
import { getSession } from "@/lib/auth-server";
import { deliver } from "@/lib/deliver";
import { prismadb } from "@/lib/prisma";
import type en from "@/locales/en.json";

type FeedbackError = keyof typeof en.AppShell.feedback.errors;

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

  const failure = await deliver("FEEDBACK_SEND", {
    from:
      process.env.NEXT_PUBLIC_APP_NAME + " <" + process.env.EMAIL_FROM + ">",
    to: recipients,
    subject: "New Feedback from: " + process.env.NEXT_PUBLIC_APP_URL,
    text: feedback,
  });
  if (failure === "not_configured") return { error: "notConfigured" };
  if (failure) return { error: "failed" };
  return { success: true };
}
