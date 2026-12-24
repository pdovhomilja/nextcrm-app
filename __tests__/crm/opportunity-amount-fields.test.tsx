// Budget and expected revenue in the two opportunity forms, from the text field to the database: the real forms and
// actions run here; only the database, the session, the side effects and the pickers are mocked.
const mockForms: { submit: () => Promise<void>; setValue: (name: string, value: unknown) => void; getFieldState: (name: string) => { error?: { message?: string } } }[] = [];
jest.mock("react-hook-form", () => {
  const actual = jest.requireActual("react-hook-form");
  return {
    ...actual,
    useForm: (options: object) => {
      const form = actual.useForm(options);
      const handle = { submit: async () => {}, setValue: form.setValue, getFieldState: form.getFieldState };
      mockForms.push(handle);
      // What the <form> gets as onSubmit.
      return { ...form, handleSubmit: (save: never) => (handle.submit = form.handleSubmit(save)) };
    },
  };
});
jest.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    require("next-intl").createTranslator({ locale: "cs", messages: require("@/locales/cz.json"), namespace }),
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/auth-client", () => ({ useSession: () => ({ data: null }) }));
jest.mock("@/components/ui/user-search-combobox", () => ({ UserSearchCombobox: () => null }));
jest.mock("@/components/ui/account-search-combobox", () => ({ AccountSearchCombobox: () => null }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "admin" } })) }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(), diffObjects: jest.fn(() => []) }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
jest.mock("@/lib/prisma", () => {
  const save = () => jest.fn(async ({ data }) => ({ id: "row", ...data }));
  const row = { id: "row", deletedAt: null };
  return {
    prismadb: {
      users: { findUnique: jest.fn(async () => ({ id: "admin", role: "admin", userStatus: "ACTIVE" })) },
      crm_Opportunities: { findUnique: jest.fn(async () => row), findFirst: jest.fn(async () => row), create: save(), update: save() },
    },
  };
});

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { Prisma } from "@prisma/client";
import { intlLocale } from "@/i18n/intl-locale";
import { prismadb } from "@/lib/prisma";
import { serializeDecimals } from "@/lib/serialize-decimals";
import { NewOpportunityForm } from "@/app/[locale]/(routes)/crm/opportunities/components/NewOpportunityForm";
import { UpdateOpportunityForm } from "@/app/[locale]/(routes)/crm/opportunities/components/UpdateOpportunityForm";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const LOCALES = ["en", "cz", "de", "uk", "nb", "ar", "sv", "hu"] as const;
type Locale = (typeof LOCALES)[number];
const db = prismadb.crm_Opportunities as unknown as Record<"create" | "update", jest.Mock>;
const saved = (write: "create" | "update") => db[write].mock.calls.map(([{ data }]) => [data.budget, data.expected_revenue]);
const lists = { saleTypes: [], salesType: [], saleStages: [], campaigns: [], currencies: [], accounts: [], contacts: [] };

function open(locale: Locale, form: React.ReactElement) {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale={intlLocale(locale)} timeZone="Europe/Prague" messages={require(`@/locales/${locale}.json`)}>
      {form}
    </NextIntlClientProvider>,
  );
  const field = (name: string) => html.match(/<input[^>]*>/g)!.find((input) => input.includes(`name="${name}"`))!;
  return { ...mockForms.at(-1)!, field };
}

// The row as the list and the detail page hand it over: decimals already numbers.
const openEdit = (locale: Locale, budget: string, revenue: string) => open(locale, <UpdateOpportunityForm {...lists} setOpen={jest.fn()} initialData={serializeDecimals({
  id: "7f1f4a0e-3c55-4a2b-9d57-0c8f6f0f2b11", name: "Deal", close_date: new Date("2027-01-04"),
  budget: new Prisma.Decimal(budget), expected_revenue: new Prisma.Decimal(revenue),
})} />);
const openNew = (locale: Locale) => {
  const form = open(locale, <NewOpportunityForm {...lists} onDialogClose={jest.fn()} />);
  form.setValue("name", "Deal");
  form.setValue("close_date", new Date("2027-01-04"));
  return form;
};

beforeEach(() => jest.clearAllMocks());

const FORMS = [["new", openNew, "create"], ["edit", (locale: Locale) => openEdit(locale, "5", "5"), "update"]] as const;

describe.each(FORMS)("the %s form", (_, openForm, write) => {
  it("has text fields: a number field changes or drops a comma before the form can read it", () => {
    const { field } = openForm("en");
    for (const name of ["budget", "expected_revenue"]) expect(field(name)).toMatch(/type="text".* inputMode="decimal"/);
  });

  it("saves 12,50 and 1.250,00 as they are meant", async () => {
    const form = openForm("cz");
    form.setValue("budget", "1.250,00");
    form.setValue("expected_revenue", "12,50");
    await form.submit();
    expect(saved(write)).toEqual([[1250, 12.5]]);
  });

  it.each(LOCALES)("refuses 1,250 next to the field, in the language of the page (%s)", async (locale) => {
    const message = require(`@/locales/${locale}.json`).Validation.amount;
    for (const name of ["budget", "expected_revenue"]) {
      const form = openForm(locale);
      form.setValue(name, "1,250");
      await form.submit();
      expect(form.getFieldState(name).error?.message).toBe(message);
    }
    expect(saved(write)).toEqual([]);
  });
});

it.each(LOCALES)("keeps saved amounts when a deal is opened and saved unchanged (%s)", async (locale) => {
  // Each in both fields: 1250 written as "1,250" would be refused, so the forms must fill in the plain number.
  const amounts = ["0", "0.5", "1.25", "999.99", "1250", "1250.50", "-12.5", "99999999999.99"];
  for (const amount of amounts) {
    await openEdit(locale, amount, "7").submit();
    await openEdit(locale, "7", amount).submit();
  }
  expect(saved("update")).toEqual(amounts.flatMap((amount) => [[Number(amount), 7], [7, Number(amount)]]));
});
