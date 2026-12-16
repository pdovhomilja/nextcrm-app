// Reply and Forward open filled from the message, even when the dialog was first rendered before the
// message had loaded. Reply goes to the sender only.
// No DOM test environment in this repo: call the component with a minimal useState and drive the dialog's onOpenChange.
const slots: unknown[] = [];
let slot = 0;
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return {
    ...actual,
    useState: (init: unknown) => {
      const i = slot++;
      if (!(i in slots)) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
      return [slots[i], (v: unknown) => { slots[i] = v; }];
    },
  };
});
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock("next-intl", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  const messages = jest.requireActual("@/locales/en.json");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages, namespace }) };
});
jest.mock("@/actions/emails/messages", () => ({ sendEmail: jest.fn() }));

import React, { type ReactElement } from "react";
import { ComposeModal } from "@/app/[locale]/(routes)/emails/components/ComposeModal";
import type { Mail } from "@/app/[locale]/(routes)/emails/data";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

type El = ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, match: (p: Record<string, unknown>) => boolean, out: El[] = []): El[] => {
  if (Array.isArray(node)) { node.forEach((n) => findAll(n, match, out)); return out; }
  if (!node || typeof node !== "object" || !("props" in node)) return out;
  const el = node as El;
  if (match(el.props)) out.push(el);
  findAll(el.props.children, match, out);
  return out;
};

const mail: Mail = {
  id: "m1",
  subject: "Quote",
  fromName: "Anna Novak",
  fromEmail: "anna@example.com",
  sentAt: new Date("2026-12-01T09:00:00Z"),
  isRead: true,
  folder: "INBOX",
  rfcMessageId: "<m1@example.com>",
  toRecipients: [{ email: "me@example.com" }, { email: "boss@example.com" }],
  ccRecipients: [{ email: "cc@example.com" }],
  bodyText: "Hello,\nthe price is 10.",
};

/** Render while the message loads, then with it, open the dialog and read the fields. */
const openWith = (mode: "reply" | "forward", message: Mail = mail) => {
  slots.length = 0;
  const render = (replyTo?: Mail) => { slot = 0; return ComposeModal({ accountId: "a1", mode, replyTo, trigger: null }); };
  render(undefined);
  const dialog = findAll(render(message), (p) => typeof p.onOpenChange === "function")[0];
  (dialog.props.onOpenChange as (o: boolean) => void)(true);
  const fields = findAll(render(message), (p) => "value" in p && typeof p.onChange === "function").map((e) => e.props.value as string);
  const [to, cc, subject, body] = fields;
  return { to, cc, subject, body };
};

it("fills a reply with the sender only, the subject and the quoted original", () => {
  const { to, cc, subject, body } = openWith("reply");
  expect(to).toBe("anna@example.com");
  expect(cc).toBe("");
  expect(subject).toBe("Re: Quote");
  expect(body).toContain("> Hello,\n> the price is 10.");
});

it("fills a forward with the original message and no recipient", () => {
  const { to, subject, body } = openWith("forward");
  expect(to).toBe("");
  expect(subject).toBe("Fwd: Quote");
  expect(body).toContain("Anna Novak <anna@example.com>");
  expect(body).toContain("Hello,\nthe price is 10.");
});

describe("a mail with only an HTML body", () => {
  const html: Mail = {
    ...mail,
    bodyText: null,
    bodyHtml:
      '<html><head><style>p { color: red }</style><script>alert("x")</script></head><body>' +
      "<div>Hello&nbsp;Anna,</div><p>Price: 10 &amp; 20 &lt;EUR&gt;</p>Thanks<br>Bob<script>steal()</script></body></html>",
  };

  it.each(["reply", "forward"] as const)("%s quotes the text without tags, scripts or styles", (mode) => {
    const { body } = openWith(mode, html);
    const text = mode === "reply" ? body.replace(/^> /gm, "") : body;
    expect(text).toContain("Hello\u00a0Anna,\nPrice: 10 & 20 <EUR>\nThanks\nBob");
    expect(body).not.toMatch(/alert|steal|color: red|<div|<p>|<br/);
  });
});
