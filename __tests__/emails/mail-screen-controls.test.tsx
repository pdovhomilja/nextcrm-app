// The mail screen shows only controls that work. Archive, junk, snooze, reply all, the "more" menu,
// the inline reply with its mute switch, search and the collapsed compose link are not there.
// Reply and Forward wait until the message has loaded.
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/en/emails",
}));
jest.mock("@/actions/emails/messages", () => ({ getEmail: () => new Promise(() => {}), deleteEmail: jest.fn(), sendEmail: jest.fn() }));
jest.mock("@/app/[locale]/(routes)/emails/use-mail", () => ({ useMail: () => [{ selected: "m1" }] }));
jest.mock("@/app/[locale]/(routes)/emails/components/account-switcher", () => ({ AccountSwitcher: () => null }));
jest.mock("@/app/[locale]/(routes)/emails/components/mail-list", () => ({ MailList: () => null }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/locales/en.json";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MailDisplay } from "@/app/[locale]/(routes)/emails/components/mail-display";
import { MailComponent } from "@/app/[locale]/(routes)/emails/components/mail";
import type { Mail } from "@/app/[locale]/(routes)/emails/data";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const mail: Mail = { id: "m1", subject: "Quote", fromName: "Anna", fromEmail: "anna@example.com", sentAt: null, isRead: true, folder: "INBOX" };
const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={en as never}>
      <TooltipProvider>{node}</TooltipProvider>
    </NextIntlClientProvider>,
  );
const srOnly = (html: string) => Array.from(html.matchAll(/<span class="sr-only">([^<]*)<\/span>/g)).map((m) => m[1]);

describe("message toolbar", () => {
  const html = render(<MailDisplay mail={mail} activeAccountId="a1" />);

  it("offers only trash, reply and forward", () => {
    expect(srOnly(html)).toEqual(["Move to trash", "Reply", "Forward"]);
  });

  it("has no inline reply and no mute switch", () => {
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('role="switch"');
  });

  it("keeps reply and forward disabled until the message has loaded", () => {
    for (const label of ["Reply", "Forward"]) {
      const button = html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*<span class="sr-only">${label}</span>`))![0];
      expect(button).toContain(" disabled=\"\"");
    }
  });
});

describe("mail screen", () => {
  const props = {
    accounts: [{ id: "a1", label: "Work", username: "me@example.com" }],
    mails: [mail],
    activeAccountId: "a1",
    activeFolder: "INBOX" as const,
    page: 1,
    totalPages: 1,
    defaultLayout: undefined,
    navCollapsedSize: 4,
  };

  it("has no search field", () => {
    expect(render(<MailComponent {...props} />)).not.toContain("placeholder=\"Search\"");
  });

  it("has no link to # when the menu is collapsed", () => {
    expect(render(<MailComponent {...props} defaultCollapsed />)).not.toContain('href="#"');
  });
});
