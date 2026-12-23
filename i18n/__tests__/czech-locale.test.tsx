/**
 * The app calls Czech "cz" (URL prefix, stored language, message file). Intl knows it only as "cs", so next-intl
 * has to get "cs", and the places that need the app's own code have to turn it back.
 */
jest.mock("next-intl/server", () => ({ getRequestConfig: (fn: unknown) => fn }));
const replace = jest.fn();
jest.mock("next/navigation", () => ({
  usePathname: () => "/cz/crm/leads", useRouter: () => ({ replace }), redirect: jest.fn(), permanentRedirect: jest.fn(),
}));

jest.mock("@/actions/user/set-language", () => ({ setLanguage: jest.fn() }));
jest.mock("@/components/ui/select", () => {
  const Nothing = () => null;
  return { Select: ({ defaultValue }: { defaultValue: string }) => `selected: ${defaultValue}`, SelectContent: Nothing, SelectItem: Nothing, SelectTrigger: Nothing, SelectValue: Nothing };
});

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createFormatter, createTranslator } from "next-intl";
import { cs, de, hu, sv } from "date-fns/locale";
import requestConfig from "@/i18n/request";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { dateFnsLocale } from "@/i18n/date-fns-locale";
import { translatePluginMessage } from "@/lib/plugins/i18n";
import { routing } from "@/i18n/routing";
import { LanguageForm } from "@/app/[locale]/(routes)/profile/components/LanguageForm";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

jest.mock("@/lib/plugins/registry", () => ({
  getRegistry: () => [{ definition: { id: "demo" }, messages: { en: { days: "{n} days" }, cz: { days: "{n, plural, one {# den} few {# dny} other {# dní}}" } } }],
}));

const configFor = async (locale: string) =>
  (requestConfig as unknown as (p: object) => Promise<{ locale: string; messages: Record<string, unknown> }>)({ requestLocale: Promise.resolve(locale) });
const plain = (s: string) => s.replace(/ /g, " ");

describe("Czech pages", () => {
  it("load the Czech messages and keep every other locale as it is", async () => {
    const codes = await Promise.all(routing.locales.map(async (l) => (await configFor(l)).locale));
    expect(codes).toEqual(["en", "cs", "de", "uk", "nb", "ar", "sv", "hu"]);
    expect((await configFor("cz")).messages).toHaveProperty("Common.cancel", "Zrušit");
  });

  it("use Czech plurals, numbers and dates", async () => {
    const { locale } = await configFor("cz");
    const t = createTranslator({ locale, messages: { days: "{n, plural, one {# den} few {# dny} other {# dní}}" } });
    expect([1, 2, 5].map((n) => t("days", { n }))).toEqual(["1 den", "2 dny", "5 dní"]);
    const format = createFormatter({ locale, timeZone: "Europe/Prague" });
    expect(plain(format.number(1234567.5))).toBe("1 234 567,5");
    expect(plain(format.dateTime(new Date("2026-03-05T12:00:00Z"), { dateStyle: "long" }))).toBe("5. března 2026");
  });

  it("keep /cz in links, the router and the current path", async () => {
    const { locale } = await configFor("cz");
    Object.assign(global, { window: { location: { pathname: "/cz/crm/leads" } }, document: { cookie: "" } });
    let pathname = "";
    const Probe = () => {
      pathname = usePathname();
      const router = useRouter();
      router.replace("/crm/leads");
      router.replace(pathname, { locale: "cz" }); // the language picker passes the stored code
      router.replace(pathname, { locale: "de" });
      return <Link href="/crm/accounts">x</Link>;
    };
    const html = renderToStaticMarkup(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={{}}><Probe /></NextIntlClientProvider>);
    expect(html).toContain('href="/cz/crm/accounts"');
    expect(pathname).toBe("/crm/leads");
    expect(replace.mock.calls.map(([href]) => href)).toEqual(["/cz/crm/leads", "/cz/crm/leads", "/de/crm/leads"]);
    expect(document.cookie).toMatch(/^NEXT_LOCALE=de;/);
  });
});

it("the language picker selects the stored code", async () => {
  const { locale, messages } = await configFor("cz");
  const html = renderToStaticMarkup(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}><LanguageForm userId="u1" /></NextIntlClientProvider>);
  expect(html).toContain("selected: cz");
});

it("plugin messages use Czech plurals", () => {
  expect([2, 5].map((n) => translatePluginMessage("demo", "days", { n }, "cz"))).toEqual(["2 dny", "5 dní"]);
});

it("date-fns gets its Czech locale for both codes", () => {
  expect([dateFnsLocale("cz"), dateFnsLocale("cs"), dateFnsLocale("de"), dateFnsLocale("sv"), dateFnsLocale("hu")]).toEqual([cs, cs, de, sv, hu]);
});
