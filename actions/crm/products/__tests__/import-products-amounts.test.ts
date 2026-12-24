jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "m" } })) }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn(async () => ({ id: "m", role: "manager" })) },
    crm_ProductCategories: { findMany: jest.fn(async () => []) },
    currency: { findMany: jest.fn(async () => [{ code: "CZK" }]) },
    crm_Products: { findMany: jest.fn(async () => []), createMany: jest.fn() },
  },
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn() }));

import { prismadb } from "@/lib/prisma";
import { importProducts } from "../import-products";

const createMany = prismadb.crm_Products.createMany as jest.Mock;
const run = (lines: string[]) => {
  const form = new FormData();
  form.set("file", new File([lines.join("\n")], "p.csv", { type: "text/csv" }));
  return importProducts(form);
};
const imported = () => createMany.mock.calls.flatMap(([{ data }]) =>
  data.map((p: Record<string, unknown>) => [p.name, p.unit_price, p.unit_cost, p.tax_rate]));

beforeEach(() => createMany.mockClear());

it("reads a file with semicolons and decimal commas", async () => {
  const res = await run([
    "name;type;unit_price;unit_cost;tax_rate;currency",
    "Desk;PRODUCT;1.250,00;980,50;21;CZK",
    "Lamp;PRODUCT;12,50;7,25;5,5;CZK",
    "Rack;PRODUCT;1\u00a0250\u00a0000,00;;21%;CZK",
  ]);
  expect(res).toEqual({ imported: 3, skipped: 0, errors: [] });
  expect(imported()).toEqual([["Desk", 1250, 980.5, 21], ["Lamp", 12.5, 7.25, 5.5], ["Rack", 1250000, null, 21]]);
});

it("reads a file with commas and thousands separators", async () => {
  await run([
    "name,type,unit_price,unit_cost,tax_rate,currency",
    'Desk,PRODUCT,"1,250.00","1,980.50",21,CZK',
    "Lamp,PRODUCT,99.00,45.00,20,CZK",
  ]);
  expect(imported()).toEqual([["Desk", 1250, 1980.5, 21], ["Lamp", 99, 45, 20]]);
});

it("rejects the rows whose price, cost or rate is unclear, and imports the others", async () => {
  const res = await run([
    "name;type;unit_price;unit_cost;tax_rate;currency",
    "A;PRODUCT;1.250;;;CZK",
    "B;PRODUCT;1,250;;;CZK",
    "C;PRODUCT;10;1,250;;CZK",
    "D;PRODUCT;10;5;abc;CZK",
    "E;PRODUCT;-1.250,00;;;CZK",
    "F;PRODUCT;10;5;120,5;CZK",
    "G;PRODUCT;0,99;;;CZK",
  ]);
  expect(res).toEqual({ imported: 1, skipped: 6, errors: [2, 3, 4, 5, 6, 7] });
  expect(imported()).toEqual([["G", 0.99, null, null]]);
});
