/**
 * A hand-edited or truncated account or contact URL shows the page's "not
 * found" view, not a server error. Account and contact ids are Postgres uuid
 * columns, where a query with any other string throws "invalid input syntax for
 * type uuid" instead of finding nothing. No DB: Prisma is a recording stub that
 * throws the same way for a non-uuid `where.id`.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/auth-client", () => ({}));
jest.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) => (key: string) => `${namespace}.${key}`,
}));

const mockCalls: string[] = [];
const mockUserId = "6a1f0e2c-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
jest.mock("@/lib/prisma", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const db = new Proxy(
    {},
    {
      get: (_t, model: string) =>
        new Proxy(
          {},
          {
            get: (_m, method: string) => async (args?: { where?: { id?: unknown } }) => {
              mockCalls.push(`${model}.${method}`);
              const id = args?.where?.id;
              if (typeof id === "string" && !UUID.test(id)) {
                throw new Error(`invalid input syntax for type uuid: "${id}"`);
              }
              if (model === "users" && method === "findUnique") return { id: mockUserId, role: "admin" };
              if (method === "findMany") return [];
              if (method === "count") return 0;
              return null;
            },
          }
        ),
    }
  );
  return { prismadb: db };
});
jest.mock("@/lib/prisma-base", () => ({
  prismaBase: { installedPlugin: { findMany: async () => [] } },
}));

(global as unknown as { React: unknown }).React = jest.requireActual("react");

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { invalidatePluginCache } from "@/lib/plugins/state";
import { getAccount } from "@/actions/crm/get-account";
import { getContact } from "@/actions/crm/get-contact";
import AccountDetailPage from "@/app/[locale]/(routes)/crm/accounts/[accountId]/page";
import ContactViewPage from "@/app/[locale]/(routes)/crm/contacts/[contactId]/page";

const MALFORMED = ["not-a-uuid", "0f8fad5b-d9cb-469f-a165", "0f8fad5b-d9cb-469f-a165-70867728950e'"];
const MISSING_UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";

type Rendered = { props: { children: unknown } };

beforeEach(() => {
  mockCalls.length = 0;
  invalidatePluginCache();
  (getSession as jest.Mock).mockResolvedValue({ user: { id: mockUserId, role: "admin" } });
});

it("the Prisma stub throws for a non-uuid id, as Postgres does", async () => {
  await expect(
    (prismadb as unknown as { crm_Accounts: { findFirst: (a: unknown) => Promise<unknown> } }).crm_Accounts.findFirst({
      where: { id: "not-a-uuid" },
    })
  ).rejects.toThrow("invalid input syntax for type uuid");
});

describe.each(MALFORMED)("malformed id %p", (id) => {
  it("getAccount reads it as missing without querying", async () => {
    await expect(getAccount(id)).resolves.toBeNull();
    expect(mockCalls).toEqual([]);
  });

  it("getContact reads it as missing without querying", async () => {
    await expect(getContact(id)).resolves.toBeNull();
    expect(mockCalls).toEqual([]);
  });

  it("the account page shows not found", async () => {
    const page = (await AccountDetailPage({ params: Promise.resolve({ accountId: id }) })) as Rendered;
    expect(page.props.children).toBe("CrmAccountDetail.notFound");
  });

  it("the contact page shows not found", async () => {
    const page = (await ContactViewPage({ params: Promise.resolve({ contactId: id }) })) as Rendered;
    expect(page.props.children).toBe("CrmContactDetail.notFound");
  });
});

describe("a well-formed id with no record", () => {
  it("getAccount and getContact still read it as missing", async () => {
    await expect(getAccount(MISSING_UUID)).resolves.toBeNull();
    await expect(getContact(MISSING_UUID)).resolves.toBeNull();
    expect(mockCalls).toEqual(
      expect.arrayContaining(["crm_Accounts.findFirst", "crm_Contacts.findFirst"])
    );
  });

  it("both pages show not found", async () => {
    const account = (await AccountDetailPage({ params: Promise.resolve({ accountId: MISSING_UUID }) })) as Rendered;
    const contact = (await ContactViewPage({ params: Promise.resolve({ contactId: MISSING_UUID }) })) as Rendered;
    expect(account.props.children).toBe("CrmAccountDetail.notFound");
    expect(contact.props.children).toBe("CrmContactDetail.notFound");
  });
});
