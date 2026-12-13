// An admin can restore these records from the audit log, so the dialog must not say "cannot be undone".
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }) }));
jest.mock("@/components/modals/alert-modal", () => ({ description }: { description?: string }) => description ?? "cannot be undone");
jest.mock("@/components/modals/right-view-notrigger", () => () => null);
jest.mock("@/actions/crm/products/delete-product", () => ({ deleteProduct: jest.fn() }));
jest.mock("@/actions/crm/targets/delete-target", () => ({ deleteTarget: jest.fn() }));
jest.mock("@/actions/crm/target-lists/delete-target-list", () => ({ deleteTargetList: jest.fn() }));
jest.mock("@/app/[locale]/(routes)/campaigns/targets/components/UpdateTargetForm", () => ({ UpdateTargetForm: () => null }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "@/locales/en.json";
import { DataTableRowActions as ProductActions } from "@/app/[locale]/(routes)/crm/products/table-components/data-table-row-actions";
import { DataTableRowActions as TargetActions } from "@/app/[locale]/(routes)/campaigns/targets/table-components/data-table-row-actions";
import { DataTableRowActions as TargetListActions } from "@/app/[locale]/(routes)/campaigns/target-lists/table-components/data-table-row-actions";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const row = (original: object) => ({ original }) as never;
const product = {
  id: "p1", name: "P", description: null, sku: null, type: "PRODUCT", status: "ACTIVE", unit_price: 1, unit_cost: null, currency: "EUR",
  tax_rate: null, unit: null, is_recurring: false, billing_period: null, category: null, created_by_user: null, _count: { accountProducts: 0 }, createdAt: new Date(0),
};
const target = { id: "t1", first_name: null, last_name: "Doe", email: null, mobile_phone: null, office_phone: null, company: null, position: null, status: true };
const targetList = { id: "l1", name: "L", description: null, status: true };

it.each([
  ["product", <ProductActions key="p" row={row(product)} />],
  ["target", <TargetActions key="t" row={row(target)} />],
  ["target list", <TargetListActions key="l" row={row(targetList)} />],
])("the delete dialog of a %s says an admin can restore it", (_name, node) => {
  const html = renderToStaticMarkup(<NextIntlClientProvider locale="en" timeZone="UTC" messages={en as never}>{node}</NextIntlClientProvider>);
  expect(html).toContain("An administrator can restore it from the audit log.");
  expect(html).not.toContain("cannot be undone");
});
