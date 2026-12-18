// Notification mails are written in the recipient's language (en, cz, de, uk, nb, ar),
// English when the stored language is missing or unknown. The en and cz text is the
// text these mails had before they were moved into the locale files (snapshot).

import { renderToReadableStream } from "react-dom/server";
import { toPlainText } from "@react-email/render";
import InviteUserEmail from "@/emails/InviteUser";
import NewTaskCommentEmail from "@/emails/NewTaskComment";
import NewTaskFromCRMEmail from "@/emails/NewTaskFromCRM";
import NewTaskFromCRMToWatchersEmail from "@/emails/NewTaskFromCRMToWatchers";
import NewTaskFromProject from "@/emails/NewTaskFromProject";
import UpdatedTaskFromProject from "@/emails/UpdatedTaskFromProject";
import { emailTranslator } from "@/lib/email-i18n";

process.env.NEXT_PUBLIC_APP_URL = "https://crm.example.test";
process.env.NEXT_PUBLIC_APP_NAME = "NextCRM";

const task = { id: "T1", title: "Call back" };
const board = { title: "Sales" };

const emails: Record<string, (userLanguage: string) => React.ReactElement> = {
  InviteUser: (userLanguage) => InviteUserEmail({ username: "Eva", invitedByUsername: "Adam", userLanguage }),
  NewTaskComment: (userLanguage) =>
    NewTaskCommentEmail({ commentFromUser: "Adam", username: "Eva", userLanguage, comment: "Looks good", taskId: "T1" }),
  NewTaskFromCRM: (userLanguage) => NewTaskFromCRMEmail({ taskFromUser: "Adam", username: "Eva", userLanguage, taskData: task }),
  NewTaskFromCRMToWatchers: (userLanguage) =>
    NewTaskFromCRMToWatchersEmail({ taskFromUser: "Adam", username: "Eva", userLanguage, taskData: task }),
  NewTaskFromProject: (userLanguage) =>
    NewTaskFromProject({ taskFromUser: "Adam", username: "Eva", userLanguage, taskData: task, boardData: board }),
  UpdatedTaskFromProject: (userLanguage) =>
    UpdatedTaskFromProject({ taskFromUser: "Adam", username: "Eva", userLanguage, taskData: task, boardData: board }),
};

// One sentence per mail and language, written by hand from the translation.
const expected: Record<string, Record<"de" | "ar" | "sv", string>> = {
  InviteUser: {
    de: "Sie wurden zur Zusammenarbeit an etwas Besonderem eingeladen",
    ar: "تمت دعوتكم للتعاون في شيء مميز",
    sv: "Du har bjudits in att samarbeta kring något särskilt",
  },
  NewTaskComment: {
    de: "Es gibt einen neuen Kommentar zu einer Aufgabe, die Sie beobachten",
    ar: "يوجد تعليق جديد على مهمة تتابعونها",
    sv: "Det finns en ny kommentar på en uppgift som du följer",
  },
  NewTaskFromCRM: { de: "Neue Aufgabe aus dem CRM-Modul", ar: "مهمة جديدة من وحدة CRM", sv: "Ny uppgift från CRM-modulen" },
  NewTaskFromCRMToWatchers: {
    de: "Neue Aufgabe im CRM - Unternehmen, das Sie beobachten",
    ar: "مهمة جديدة في CRM - شركة تتابعونها",
    sv: "Ny uppgift i CRM - företag som du följer",
  },
  NewTaskFromProject: {
    de: "Neue Aufgabe aus dem Projekt - Sales",
    ar: "مهمة جديدة من المشروع - Sales",
    sv: "Ny uppgift från projektet - Sales",
  },
  UpdatedTaskFromProject: {
    de: "Eine Aufgabe im Projekt - Sales - wurde aktualisiert",
    ar: "تم تحديث مهمة في المشروع - Sales",
    sv: "En uppgift i projektet - Sales - har uppdaterats",
  },
};

// Waits for the Tailwind component, which suspends on its first render.
const html = async (el: React.ReactElement) => {
  const stream = await renderToReadableStream(el);
  await stream.allReady;
  return new Response(stream).text();
};
const text = async (el: React.ReactElement) => toPlainText(await html(el));

describe.each(Object.keys(emails))("%s", (name) => {
  const email = emails[name];

  it("keeps its English and Czech text", async () => {
    expect(await text(email("en"))).toMatchSnapshot("en");
    expect(await text(email("cz"))).toMatchSnapshot("cz");
  });

  it("is German for a German recipient", async () => {
    const body = await html(email("de"));
    expect(body).toContain(expected[name].de);
    expect(body).toContain("Guten Tag Eva,");
  });

  if (name === "InviteUser") {
    it("has a grammatical German invitation sentence", async () => {
      // The sentence spans two paragraphs of the template, as in English.
      const body = (await text(email("de"))).replace(/\s+/g, " ");
      expect(body).toContain("Adam hat Sie in die App NextCRM zur Zusammenarbeit eingeladen:https://crm.example.test.");
    });
  }

  it("is Swedish for a Swedish recipient", async () => {
    const body = await html(email("sv"));
    expect(body).toContain(expected[name].sv);
    expect(body).toContain("Hej Eva,");
    expect(body).toMatch(/<html[^>]*dir="ltr"[^>]*lang="sv"/);
  });

  it("is Arabic, right to left, for an Arabic recipient", async () => {
    const body = await html(email("ar"));
    expect(body).toContain(expected[name].ar);
    expect(body).toMatch(/<html[^>]*dir="rtl"[^>]*lang="ar"/);
  });

  it("is English for an unknown or missing language", async () => {
    const en = await text(email("en"));
    expect(await text(email("xx"))).toBe(en);
    expect(await text(email(undefined as unknown as string))).toBe(en);
  });
});

describe("subjects", () => {
  it("are in the recipient's language, English for an unknown one", () => {
    expect(emailTranslator("de").t("common.newTaskSubject", { title: "X" })).toBe("Neue Aufgabe - X.");
    expect(emailTranslator("cz").t("common.newTaskSubject", { title: "X" })).toBe("Nový úkol - X.");
    expect(emailTranslator("en").t("taskComment.subject", { title: "X" })).toBe("New comment on task X.");
    expect(emailTranslator("uk").t("updatedTask.subject", { title: "X" })).toBe("Завдання - X - оновлено.");
    expect(emailTranslator("sv").t("common.newTaskSubject", { title: "X" })).toBe("Ny uppgift - X.");
    expect(emailTranslator("toString").lang).toBe("en");
    expect(emailTranslator("xx").t("updatedTask.subject", { title: "X" })).toBe("Task - X - was updated.");
    expect(emailTranslator(null).lang).toBe("en");
    expect(emailTranslator("cz").lang).toBe("cs");
    expect(emailTranslator("ar").dir).toBe("rtl");
  });
});
