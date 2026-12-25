// The prices, discounts and rates of these forms are text fields. The real actions run here, with their schemas and
// services; only the database, the session and the side effects are mocked.
jest.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    require("next-intl").createTranslator({ locale: "cs", messages: require("@/locales/cz.json"), namespace }),
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "admin" } })) }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(), diffObjects: jest.fn(() => []) }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
jest.mock("@/lib/currency", () => ({ getSnapshotRate: jest.fn(async () => null), getDefaultCurrency: jest.fn(async () => "CZK") }));
jest.mock("@/lib/prisma", () => {
  const row = { id: "row", opportunityId: "o", contractId: "c", accountId: "a", currency: "CZK", deletedAt: null, status: "ACTIVE" };
  const table = () => ({
    findUnique: jest.fn(async () => row),
    findFirst: jest.fn(async () => row),
    findMany: jest.fn(async () => []),
    create: jest.fn(async ({ data }) => ({ id: "row", lineItems: [], ...data })),
    update: jest.fn(async ({ data }) => ({ id: "row", ...data })),
  });
  const tables: Record<string, ReturnType<typeof table>> = {};
  return { prismadb: new Proxy({}, { get: (_, name: string) => (tables[name] ??= table()) }) };
});

import { prismadb } from "@/lib/prisma";
import { createProduct } from "@/actions/crm/products/create-product";
import { updateProduct } from "@/actions/crm/products/update-product";
import { addOpportunityLineItem } from "@/actions/crm/opportunity-line-items/add-line-item";
import { updateOpportunityLineItem } from "@/actions/crm/opportunity-line-items/update-line-item";
import { addContractLineItem } from "@/actions/crm/contract-line-items/add-line-item";
import { updateContractLineItem } from "@/actions/crm/contract-line-items/update-line-item";
import { createNewContract } from "@/actions/crm/contracts/create-new-contract";
import { updateContract } from "@/actions/crm/contracts/update-contract";
import { assignProduct } from "@/actions/crm/account-products/assign-product";
import { updateAssignment } from "@/actions/crm/account-products/update-assignment";
import { createOpportunity } from "@/actions/crm/opportunities/create-opportunity";
import { updateOpportunity } from "@/actions/crm/opportunities/update-opportunity";

const db = prismadb as unknown as Record<string, Record<"findUnique" | "findFirst" | "create" | "update", jest.Mock>>;
const REFUSED = "Zadejte jen číslo bez oddělovačů tisíců, například 1250,50.";

beforeEach(() => {
  jest.clearAllMocks();
  db.users.findUnique.mockResolvedValue({ id: "admin", role: "admin", userStatus: "ACTIVE" });
  db.crm_AccountProducts.findFirst.mockResolvedValue(null); // the product is not assigned yet
});

const product = { name: "Widget", type: "PRODUCT", status: "ACTIVE", currency: "CZK", is_recurring: false };
const line = { name: "Widget", quantity: 2, discount_type: "PERCENTAGE", discount_value: "0", sort_order: 0 };
const day = new Date("2027-01-04");
const contract = {
  title: "Support", startDate: day, endDate: day, renewalReminderDate: day, customerSignedDate: day, companySignedDate: day,
  description: "", account: "", assigned_to: "", currency: "CZK",
};
const assignment = { accountId: "a", productId: "p", quantity: 1, currency: "CZK", start_date: day };

type Case = [string, (input: never) => Promise<unknown>, object, string, string, "create" | "update"];
const FIELDS: Case[] = [
  ["new product", createProduct, product, "unit_price", "crm_Products", "create"],
  ["new product", createProduct, { ...product, unit_price: "1" }, "unit_cost", "crm_Products", "create"],
  ["edited product", updateProduct, { id: "p" }, "unit_price", "crm_Products", "update"],
  ["edited product", updateProduct, { id: "p" }, "unit_cost", "crm_Products", "update"],
  ["new quote line", addOpportunityLineItem, { ...line, opportunityId: "o" }, "unit_price", "crm_OpportunityLineItems", "create"],
  ["edited quote line", updateOpportunityLineItem, { id: "l", quantity: 1 }, "unit_price", "crm_OpportunityLineItems", "update"],
  ["edited quote line", updateOpportunityLineItem, { id: "l", quantity: 1, unit_price: "9000", discount_type: "FIXED" }, "discount_value", "crm_OpportunityLineItems", "update"],
  ["new contract line", addContractLineItem, { ...line, contractId: "c" }, "unit_price", "crm_ContractLineItems", "create"],
  ["edited contract line", updateContractLineItem, { id: "l", quantity: 1 }, "unit_price", "crm_ContractLineItems", "update"],
  ["edited contract line", updateContractLineItem, { id: "l", quantity: 1, unit_price: "9000", discount_type: "FIXED" }, "discount_value", "crm_ContractLineItems", "update"],
  ["new contract", createNewContract, contract, "value", "crm_Contracts", "create"],
  ["edited contract", updateContract, { ...contract, id: "c", v: 0, status: "SIGNED" }, "value", "crm_Contracts", "update"],
  ["assigned product", assignProduct, assignment, "custom_price", "crm_AccountProducts", "create"],
  ["edited assignment", updateAssignment, { id: "row" }, "custom_price", "crm_AccountProducts", "update"],
];

describe.each(FIELDS)("%s", (_, action, rest, field, table, write) => {
  const send = (text: string) => action({ ...rest, [field]: text } as never);
  const saved = () => db[table][write].mock.calls.map(([args]) => args.data[field]);

  it.each([["1250.00", 1250], ["1250,50", 1250.5], ["1.250,00", 1250], ["1,250.00", 1250], ["1\u00a0250,00", 1250]])(
    `saves ${field} %j as %d`, async (text, amount) => {
      await expect(send(text)).resolves.toHaveProperty("data");
      expect(saved()).toEqual([amount]);
    });

  it.each(["1,250", "1.250", "12abc"])(`refuses ${field} %j and says in Czech how to write it`, async (text) => {
    await expect(send(text)).resolves.toEqual({ fieldErrors: { [field]: [REFUSED] } });
    expect(saved()).toEqual([]);
  });
});

it.each([["new", createProduct, { ...product, unit_price: "1" }, "create"], ["edited", updateProduct, { id: "p" }, "update"]] as const)(
  "reads the tax rate of a %s product with a decimal comma", async (_, action, rest, write) => {
    await action({ ...rest, tax_rate: "5,5" } as never);
    expect(db.crm_Products[write].mock.calls[0][0].data.tax_rate).toBe(5.5);
  });

it.each([
  ["quote", addOpportunityLineItem, { opportunityId: "o" }, "crm_OpportunityLineItems"],
  ["contract", addContractLineItem, { contractId: "c" }, "crm_ContractLineItems"],
] as const)("works out a %s line with a discount of 12,5 %%: 2 × 1 250,00 less 312,50", async (_, action, parent, table) => {
  await action({ ...line, ...parent, unit_price: "1250,00", discount_value: "12,5" } as never);
  expect(db[table].create.mock.calls[0][0].data).toMatchObject({ unit_price: 1250, discount_value: 12.5, line_total: 2187.5 });
});

it("keeps empty fields as before: no cost, no custom price, the price of the catalogue on a line", async () => {
  await updateProduct({ id: "p", unit_cost: "", tax_rate: "" });
  expect(db.crm_Products.update.mock.calls[0][0].data).toMatchObject({ unit_cost: null, tax_rate: null });
  await updateAssignment({ id: "row", custom_price: "" });
  await updateAssignment({ id: "row", custom_price: null });
  expect(db.crm_AccountProducts.update.mock.calls.map(([a]) => a.data.custom_price)).toEqual([null, null]);
  db.crm_Products.findUnique.mockResolvedValueOnce({ id: "p", name: "Widget", sku: null, status: "ACTIVE", deletedAt: null, unit_price: 750 });
  await addOpportunityLineItem({ ...line, opportunityId: "o", productId: "p", unit_price: "" } as never);
  expect(db.crm_OpportunityLineItems.create.mock.calls[0][0].data).toMatchObject({ unit_price: 750, line_total: 1500 });
});

describe.each([
  ["new", createOpportunity, { name: "Deal" }, "create"],
  ["edited", updateOpportunity, { id: "row", name: "Deal" }, "update"],
] as const)("%s opportunity", (_, action, rest, write) => {
  const send = (amounts: object) => action({ ...rest, ...amounts } as never);
  const saved = () => db.crm_Opportunities[write].mock.calls.map(([args]) => [args.data.budget, args.data.expected_revenue]);

  it.each([
    ["12,50", 12.5], ["1.250,00", 1250], ["1,250.00", 1250], ["1\u00a0250,00", 1250], ["1250.50", 1250.5], ["0", 0], ["0,00", 0], ["-1.250,00", -1250],
  ])("saves %j as %d", async (text, amount) => {
    expect((await send({ budget: text, expected_revenue: "7" })).error).toBeUndefined();
    expect((await send({ budget: "7", expected_revenue: text })).error).toBeUndefined();
    expect(saved()).toEqual([[amount, 7], [7, amount]]);
  });

  it.each(["1,250", "1.250", "12abc", "abc"])("refuses %j, says in Czech how to write it and saves nothing", async (text) => {
    await expect(send({ budget: text, expected_revenue: "7" })).resolves.toEqual({ error: REFUSED });
    await expect(send({ budget: "7", expected_revenue: text })).resolves.toEqual({ error: REFUSED });
    expect(saved()).toEqual([]);
  });

  it("does not write an empty or missing amount: a new deal gets 0, an edited one keeps what it had", async () => {
    await send({ budget: "", expected_revenue: "" });
    await send({});
    expect(saved()).toEqual([[undefined, undefined], [undefined, undefined]]);
  });
});
