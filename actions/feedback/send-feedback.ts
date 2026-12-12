"use server";
import { getSession } from "@/lib/auth-server";
import resendHelper from "@/lib/resend";
import { prismadb } from "@/lib/prisma";

/** `error` is a key of `AppShell.feedback.errors` in locales/*.json. */
export async function sendFeedback(data: { feedback: string }) {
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
    console.log("[FEEDBACK_SEND]", error);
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
    console.log("[FEEDBACK_SEND]", error);
    return { error: "failed" };
  }
}
