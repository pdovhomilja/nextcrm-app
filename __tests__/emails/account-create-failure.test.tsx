// When the server refuses a new e-mail account, the dialog says so, without the host, login or password.
// No DOM test environment in this repo: call the component with a minimal useState and click Save's onClick.
const slots: unknown[] = [];
let slot = 0;
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return {
    ...actual,
    useState: (init: unknown) => {
      const i = slot++;
      if (!(i in slots)) slots[i] = typeof init === "function" ? (init as () => unknown)() : init;
      return [slots[i], (v: unknown) => { slots[i] = typeof v === "function" ? (v as (p: unknown) => unknown)(slots[i]) : v; }];
    },
  };
});
const refresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
jest.mock("next-intl", () => {
  const { createTranslator } = jest.requireActual("next-intl");
  const messages = jest.requireActual("@/locales/cz.json");
  return {
    useLocale: () => "cs",
    useTranslations: (namespace: string) => createTranslator({ locale: "cs", messages, namespace }),
  };
});
jest.mock("@/actions/emails/accounts", () => ({
  createEmailAccount: jest.fn(),
  deleteEmailAccount: jest.fn(),
  setEmailAccountActive: jest.fn(),
  testEmailConnection: jest.fn(),
  listImapFolders: jest.fn(),
}));
jest.mock("@/actions/emails/sync", () => ({ triggerSync: jest.fn() }));

import React, { type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createEmailAccount } from "@/actions/emails/accounts";
import { EmailAccountsList } from "@/app/[locale]/(routes)/profile/components/EmailAccountsList";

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
const render = () => { slot = 0; return EmailAccountsList({ accounts: [] }); };
const save = () => findAll(render(), (p) => typeof p.onClick === "function" && p.children === "Uložit")[0];
const shown = () => renderToStaticMarkup(<>{findAll(render(), (p) => typeof p.className === "string" && p.className.includes("text-destructive"))}</>);

beforeEach(() => { slots.length = 0; jest.clearAllMocks(); });

it("says the account could not be saved and keeps the dialog open", async () => {
  (createEmailAccount as jest.Mock).mockRejectedValue(new Error("Mail host is not allowed"));
  render();
  await (save().props.onClick as () => Promise<void>)();
  expect(shown()).toContain("Účet se nepodařilo uložit. Zkontrolujte údaje a zkuste to znovu.");
  expect(shown()).not.toContain("host");
  expect(refresh).not.toHaveBeenCalled();
});

it("closes the dialog when the account is saved", async () => {
  (createEmailAccount as jest.Mock).mockResolvedValue({ id: "x" });
  render();
  await (save().props.onClick as () => Promise<void>)();
  expect(refresh).toHaveBeenCalled();
  expect(shown()).not.toContain("Účet se nepodařilo uložit");
});
