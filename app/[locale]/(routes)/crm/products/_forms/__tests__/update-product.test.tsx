// No DOM test environment in this repo: call the form directly with a minimal
// stand-in for useState and submit the returned <form> with a FormData.
jest.mock("react", () => ({ ...jest.requireActual("react"), useState: (init: unknown) => [init, () => undefined] }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock("next-intl", () => {
  const en = jest.requireActual("@/locales/en.json");
  const get = (path: string) => path.split(".").reduce((o, k) => o[k], en);
  return { useTranslations: (ns: string) => (key: string) => get(`${ns}.${key}`) };
});
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
const execute = jest.fn(async () => undefined);
jest.mock("@/hooks/use-action", () => ({ useAction: () => ({ execute, fieldErrors: undefined, isLoading: false }) }));
jest.mock("@/actions/crm/products/update-product", () => ({ updateProduct: jest.fn() }));

import React, { type ReactElement } from "react";
import en from "@/locales/en.json";
import UpdateProductForm from "@/app/[locale]/(routes)/crm/products/_forms/update-product";

// Jest compiles JSX in classic mode, so the component file needs React in scope.
(global as unknown as { React: typeof React }).React = React;

type El = ReactElement<Record<string, unknown>>;
const find = (node: unknown, match: (p: Record<string, unknown>) => boolean): El | undefined => {
  if (Array.isArray(node)) { for (const n of node) { const f = find(n, match); if (f) return f; } return undefined; }
  if (!node || typeof node !== "object" || !("props" in node)) return undefined;
  const el = node as El;
  return match(el.props) ? el : find(el.props.children, match);
};

const PRODUCT = {
  id: "P", name: "Widget", description: "Old", sku: "W-1", type: "PRODUCT", status: "ACTIVE", unit_price: 10,
  unit_cost: 4, currency: "USD", tax_rate: 21, unit: "pcs", unit_code: "H87", is_recurring: false, billing_period: null,
  category: { id: "C", name: "Tools" },
};

async function submit(values: Record<string, string>) {
  const tree = UpdateProductForm({ onOpen: true, setOpen: () => undefined, product: PRODUCT, categories: [] });
  const form = find(tree, (p) => typeof p.action === "function")!;
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  await (form.props.action as (d: FormData) => Promise<void>)(data);
  return (execute.mock.calls[0] as unknown[])[0];
}

beforeEach(() => execute.mockClear());

it("sends an emptied optional field as empty, so the update clears it", async () => {
  const sent = await submit({
    name: "Widget", type: "PRODUCT", status: "ACTIVE", unit_price: "10", currency: "USD",
    sku: "", unit_cost: "", tax_rate: "", unit: "", description: "", categoryId: "",
  });
  expect(sent).toMatchObject({ sku: "", unit_cost: "", tax_rate: "", unit: "", description: "", categoryId: null });
});

it("still sends the values the user kept", async () => {
  const sent = await submit({
    name: "Widget", type: "PRODUCT", status: "ACTIVE", unit_price: "10", currency: "USD",
    sku: "W-1", unit_cost: "4", tax_rate: "21", unit: "pcs", description: "Old", categoryId: "C",
  });
  expect(sent).toMatchObject({ sku: "W-1", unit_cost: "4", tax_rate: "21", unit: "pcs", description: "Old", categoryId: "C" });
});

it("offers a translated no-category choice and sends it as null", async () => {
  const tree = UpdateProductForm({ onOpen: true, setOpen: () => undefined, product: PRODUCT, categories: [] });
  const select = find(tree, (p) => p.id === "categoryId")!;
  const none = (select.props.data as { id: string; name: string }[])[0];
  expect(none.name).toBe(en.ProductsPage.noCategory);
  const sent = await submit({ name: "Widget", type: "PRODUCT", status: "ACTIVE", unit_price: "10", currency: "USD", categoryId: none.id });
  expect(sent).toMatchObject({ categoryId: null });
});

it("opens a product without a category on the no-category choice", () => {
  const tree = UpdateProductForm({ onOpen: true, setOpen: () => undefined, product: { ...PRODUCT, category: null }, categories: [] });
  const select = find(tree, (p) => p.id === "categoryId")!;
  const none = (select.props.data as { id: string }[])[0];
  expect(select.props.defaultValue).toBe(none.id);
});

it("opens on the unit code of the product and sends no code as null", async () => {
  const tree = UpdateProductForm({ onOpen: true, setOpen: () => undefined, product: PRODUCT, categories: [] });
  const select = find(tree, (p) => p.id === "unit_code")!;
  expect(select.props.defaultValue).toBe("H87");
  const none = (select.props.data as { id: string }[])[0];
  const values = { name: "Widget", type: "PRODUCT", status: "ACTIVE", unit_price: "10", currency: "USD" };
  expect(await submit({ ...values, unit_code: none.id })).toMatchObject({ unit_code: null });
  execute.mockClear();
  expect(await submit({ ...values, unit_code: "HUR" })).toMatchObject({ unit_code: "HUR" });
});
