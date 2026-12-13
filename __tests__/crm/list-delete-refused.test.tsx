// The delete button of a list must say what the server answered, not "deleted" every time.
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
let dialog: { onConfirm: () => Promise<void> };
jest.mock("@/components/modals/alert-modal", () => (props: typeof dialog) => { dialog = props; return null; });
jest.mock("@/app/[locale]/(routes)/crm/contracts/_forms/update-contract", () => () => null);
jest.mock("@/actions/crm/products/delete-product", () => ({ deleteProduct: jest.fn() }));
jest.mock("@/actions/crm/contracts/delete-contract", () => ({ deleteContract: jest.fn() }));
jest.mock("@/actions/campaigns/templates/delete-template", () => ({ deleteTemplate: jest.fn() }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import cz from "@/locales/cz.json";
import { deleteProduct } from "@/actions/crm/products/delete-product";
import { deleteContract } from "@/actions/crm/contracts/delete-contract";
import { deleteTemplate } from "@/actions/campaigns/templates/delete-template";
import { DataTableRowActions as ProductActions } from "@/app/[locale]/(routes)/crm/products/table-components/data-table-row-actions";
import { DataTableRowActions as ContractActions } from "@/app/[locale]/(routes)/crm/contracts/table-components/data-table-row-actions";
import TemplatesView from "@/app/[locale]/(routes)/campaigns/templates/components/TemplatesView";

(global as unknown as { React: typeof React }).React = React; // tsconfig compiles JSX the classic way in jest

const row = (original: object) => ({ original }) as never;
const product = {
  id: "p1", name: "P", description: null, sku: null, type: "PRODUCT", status: "ACTIVE", unit_price: 1, unit_cost: null, currency: "EUR",
  tax_rate: null, unit: null, is_recurring: false, billing_period: null, category: null, created_by_user: null, _count: { accountProducts: 0 }, createdAt: new Date(0),
};
const contract = {
  id: "c1", v: 0, title: "C", value: 1, startDate: null, endDate: null, renewalReminderDate: null, customerSignedDate: null, companySignedDate: null,
  description: null, account: null, assigned_to: null, createdAt: null, createdBy: null, updatedAt: null, updatedBy: null, status: "SIGNED", type: null,
  currency: null, assigned_account: null, assigned_to_user: null,
};
const template = { id: "t1", name: "T", created_on: null, created_by_user: null };

const LISTS = [
  ["product", <ProductActions key="p" row={row(product)} />, deleteProduct, "Produkt byl smazán"],
  ["contract", <ContractActions key="c" row={row(contract)} />, deleteContract, "Smlouva byla smazána"],
  ["template", <TemplatesView key="t" data={[template] as never} />, deleteTemplate, "Šablona byla smazána"],
] as const;

const confirmDelete = async (node: React.ReactNode, action: unknown, answer: object) => {
  (action as jest.Mock).mockResolvedValue(answer);
  renderToStaticMarkup(<NextIntlClientProvider locale="cs" timeZone="UTC" messages={cz as never}>{node}</NextIntlClientProvider>);
  await dialog.onConfirm();
};

beforeEach(() => jest.clearAllMocks());

it("closes the template dialog and says so when the delete action throws", async () => {
  (deleteTemplate as jest.Mock).mockRejectedValue(new Error("network"));
  renderToStaticMarkup(<NextIntlClientProvider locale="cs" timeZone="UTC" messages={cz as never}>{LISTS[2][1]}</NextIntlClientProvider>);
  await dialog.onConfirm();
  expect(toast.error).toHaveBeenCalledWith("Při mazání šablony se něco pokazilo. Zkuste to prosím znovu.");
  expect(toast.success).not.toHaveBeenCalled();
});

describe.each(LISTS)("%s list", (_name, node, action, deleted) => {
  it("shows the refusal and no success", async () => {
    await confirmDelete(node, action, { error: "Forbidden" });
    expect(toast.error).toHaveBeenCalledWith(cz.DataTable.errors.forbidden);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says deleted when it was", async () => {
    await confirmDelete(node, action, { id: "x" });
    expect(toast.success).toHaveBeenCalledWith(deleted);
    expect(toast.error).not.toHaveBeenCalled();
  });
});
