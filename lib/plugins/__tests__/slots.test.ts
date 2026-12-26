import { Prisma } from "@prisma/client";
import { definePlugin, type Role } from "@nextcrm/plugin-sdk";
const Comp = () => null;
const plugins = [
  { source: "public", messages: {}, definition: definePlugin({ id: "p-one", name: "One", version: "1.0.0", sdk: "^0.2.0", description: "", permissions: [],
    extensions: (x) => {
      x.accountTab({ id: "all", title: "t.all", component: Comp });
      x.accountTab({ id: "mgr", title: "t.mgr", component: Comp, roles: ["manager", "admin"] });
      x.accountPanel({ id: "panel", component: Comp });
      x.page({ path: "expiring", title: "p.exp", component: Comp, roles: ["manager"] });
      x.page({ path: "a/b", title: "p.ab", component: Comp });
      x.invoicePanel({ id: "pay", component: Comp });
      x.companyRegistry({ countries: ["CZ"], lookup: async () => null });
    } }) },
];
jest.mock("@/lib/plugins/state", () => ({ getEnabledPlugins: jest.fn(async () => plugins) }));
import { findPluginPage, getAccountPanels, getAccountTabs, getCompanyRegistryProviders, getInvoicePanels } from "@/lib/plugins/slots";

it("filters tabs and panels by role", async () => {
  expect((await getAccountTabs("user")).map((s) => s.tab.id)).toEqual(["all"]);
  expect((await getAccountTabs("manager")).map((s) => s.tab.id)).toEqual(["all", "mgr"]);
  expect(await getAccountPanels("user")).toHaveLength(1);
});

it("finds pages by joined path and role", async () => {
  expect(await findPluginPage("p-one", ["expiring"], "user")).toBeNull();
  expect((await findPluginPage("p-one", ["expiring"], "manager"))?.page.path).toBe("expiring");
  expect((await findPluginPage("p-one", ["a", "b"], "user"))?.page.path).toBe("a/b");
  expect(await findPluginPage("other", ["a", "b"], "admin")).toBeNull();
});

it("lists registry providers of enabled plugins", async () => {
  expect((await getCompanyRegistryProviders()).map((r) => r.provider.countries)).toEqual([["CZ"]]);
});

it("shows a partner no plugin tab, panel or page unless a plugin lists the role", async () => {
  expect(await getAccountTabs("partner")).toEqual([]);
  expect(await getAccountPanels("partner")).toEqual([]);
  expect(await findPluginPage("p-one", ["a", "b"], "partner")).toBeNull();
});

const money = (n: number) => new Prisma.Decimal(n);
it("shows invoice panels only to those who may add a payment to the invoice", async () => {
  const panels = async (role: Role, invoice: object = {}) =>
    (await getInvoicePanels({ type: "INVOICE", status: "ISSUED", createdBy: "u1", currency: "EUR", balanceDue: money(100), creditNotes: [], ...invoice }, { id: "u1", role })).map((p) => p.panel.id);
  for (const role of ["user", "manager", "admin"] as const) expect(await panels(role)).toEqual(["pay"]);
  expect(await panels("partner")).toEqual([]);
  expect(await panels("user", { createdBy: "u2" })).toEqual([]);
  expect(await panels("manager", { createdBy: "u2" })).toEqual(["pay"]);
  for (const status of ["DRAFT", "PAID", "CANCELLED"]) expect(await panels("admin", { status })).toEqual([]);
  expect(await panels("admin", { type: "CREDIT_NOTE" })).toEqual([]);
  const credited = (grandTotal: number, currency = "EUR") => ({ creditNotes: [{ number: "C1", currency, grandTotal: money(grandTotal) }] });
  expect(await panels("admin", credited(40))).toEqual(["pay"]);
  expect(await panels("admin", credited(100))).toEqual([]);
  expect(await panels("admin", credited(1, "CZK"))).toEqual([]);
});
