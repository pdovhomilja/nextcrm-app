/**
 * The invoice forms offer only active products that are not deleted. A product
 * deleted from the web app or over MCP keeps its status, so the picker query
 * must filter deletedAt itself. No DB: Prisma is a recording stub.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "u1", role: "user" } })) }));
jest.mock("@/lib/auth-client", () => ({}));
jest.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
jest.mock("@/app/[locale]/(routes)/invoices/data/get-invoices", () => ({
  getInvoiceById: jest.fn(async () => ({ id: "inv-1", status: "DRAFT", account: { billing_country: null }, lineItems: [] })),
}));

const mockProductQueries: unknown[] = [];
jest.mock("@/lib/prisma", () => ({
  prismadb: new Proxy(
    {},
    {
      get: (_t, model: string) =>
        new Proxy(
          {},
          {
            get: (_m, method: string) => async (args: unknown) => {
              if (model === "users" && method === "findUnique") return { id: "u1", role: "user" };
              if (model === "crm_Products") mockProductQueries.push(args);
              return method === "findMany" ? [] : null;
            },
          },
        ),
    },
  ),
}));

(global as unknown as { React: unknown }).React = jest.requireActual("react");

import NewInvoicePage from "@/app/[locale]/(routes)/invoices/new/page";
import EditInvoicePage from "@/app/[locale]/(routes)/invoices/[invoiceId]/edit/page";

beforeEach(() => { mockProductQueries.length = 0; });

it.each([
  ["invoices/new", () => NewInvoicePage()],
  ["invoices/[invoiceId]/edit", () => EditInvoicePage({ params: Promise.resolve({ invoiceId: "inv-1" }) })],
])("%s lists only active, not deleted products", async (_name, page) => {
  await page();
  expect(mockProductQueries).toEqual([expect.objectContaining({ where: { status: "ACTIVE", deletedAt: null } })]);
});
