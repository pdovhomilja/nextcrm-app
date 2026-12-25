// The length limit of the annual revenue in the two real account forms. Only the actions, the session and the pickers
// are mocked. The server's side is in lib/crm/accounts/__tests__/service.test.ts.
type Form = {
  setValue: (name: string, value: unknown) => void;
  trigger: (name: string) => Promise<boolean>;
  getFieldState: (name: string) => { error?: { message?: string } };
};
const mockForms: Form[] = [];
jest.mock("react-hook-form", () => {
  const actual = jest.requireActual("react-hook-form");
  return {
    ...actual,
    useForm: (options: object) => {
      const form = actual.useForm(options);
      mockForms.push(form);
      return form;
    },
  };
});
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/auth-client", () => ({ useSession: () => ({ data: null }) }));
jest.mock("@/components/ui/user-search-combobox", () => ({ UserSearchCombobox: () => null }));
jest.mock("@/app/[locale]/(routes)/crm/accounts/components/VatCheckButton", () => ({ VatCheckButton: () => null }));
jest.mock("@/actions/crm/accounts/create-account", () => ({ createAccount: jest.fn() }));
jest.mock("@/actions/crm/accounts/update-account", () => ({ updateAccount: jest.fn() }));
jest.mock("@/actions/crm/accounts/lookup-company", () => ({ getRegistryCountries: jest.fn(), lookupCompany: jest.fn() }));
jest.mock("@/actions/crm/get-industries", () => ({ getIndustries: jest.fn() }));
jest.mock("@/actions/crm/price-lists/queries", () => ({ getPriceListOptions: jest.fn() }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { NewAccountForm } from "@/app/[locale]/(routes)/crm/accounts/components/NewAccountForm";
import { UpdateAccountForm } from "@/app/[locale]/(routes)/crm/accounts/components/UpdateAccountForm";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const LONG = "9".repeat(101);

/** The message beside the field once this value is entered */
async function messageFor(locale: "en" | "cz", form: React.ReactElement, value: string) {
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale === "cz" ? "cs" : locale} timeZone="Europe/Prague" messages={require(`@/locales/${locale}.json`)}>
      {form}
    </NextIntlClientProvider>,
  );
  const { setValue, trigger, getFieldState } = mockForms.at(-1)!;
  setValue("annual_revenue", value);
  await trigger("annual_revenue");
  return getFieldState("annual_revenue").error?.message;
}
const edit = (annual_revenue: string | null) => (
  <UpdateAccountForm open={jest.fn()} initialData={{ id: "7f1f4a0e-3c55-4a2b-9d57-0c8f6f0f2b11", name: "Acme", annual_revenue }} />
);

it.each([
  ["new", <NewAccountForm key="new" industries={[]} onFinish={jest.fn()} />],
  ["edit", edit("1000")],
])("the %s form takes 100 characters and says so in the user's language", async (_, form) => {
  expect(await messageFor("en", form, LONG)).toBe("Enter at most 100 characters.");
  expect(await messageFor("cz", form, LONG)).toBe("Zadejte nejvýše 100 znaků.");
  expect(await messageFor("en", form, "9".repeat(100))).toBeUndefined();
});

it("the edit form takes a longer value only when the account has it already", async () => {
  expect(await messageFor("en", edit(LONG), LONG)).toBeUndefined();
  expect(await messageFor("en", edit(LONG), `${LONG}9`)).toBe("Enter at most 100 characters.");
});
