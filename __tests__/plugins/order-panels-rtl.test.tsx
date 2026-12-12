import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { translatePluginMessage } from "@/lib/plugins/i18n";
import { OrderPanel as OdooPanel } from "@/plugins/odoo-connector/ui/OrderPanel";
import { OrderPanel as OxoPanel } from "@/plugins/oxo-erp-connector/ui/OrderPanel";

// Jest compiles JSX in classic mode, so the component files need React in scope.
(global as unknown as { React: typeof React }).React = React;

const render = async (Panel: unknown, pluginId: string, locale: "ar" | "en", records: Record<string, unknown>) => {
  const ctx = {
    locale,
    settings: { url: "https://erp.example.com", timeZone: "UTC" },
    data: { orders: { get: async () => ({ status: "READY" }) } },
    store: { get: async (key: string) => records[key.split(":")[0]] ?? null },
    t: (key: string, params?: never) => translatePluginMessage(pluginId, key, params, locale),
  };
  return renderToStaticMarkup(await (Panel as (p: unknown) => Promise<React.ReactElement>)({ orderId: "o1", ctx }));
};
const send = { waitingSince: "2026-01-15T10:30:00Z", lastError: "timeout" };
const invoice = { number: "INV/2026/0012", due: "2026-02-20", amount: -120, residual: 0, paymentState: "paid" };
const link = { odooId: 1, name: "S1", state: "sale", total: null, totalDiffers: false, priceDiffs: [], deliveries: [], invoices: [invoice], created: [] };

describe("connector order panels keep dates and amounts whole in Arabic", () => {
  it("odoo: waiting date and invoice values", async () => {
    const html = await render(OdooPanel, "odoo-connector", "ar", { send, order: link });
    expect(html).toContain("<bdi>2026-01-15 10:30 (UTC)</bdi>");
    for (const value of ["INV/2026/0012", "2026-02-20", "-120", "0"]) expect(html).toContain(`<bdi>${value}</bdi>`);
  });

  it("oxo-erp: waiting date", async () => {
    expect(await render(OxoPanel, "oxo-erp-connector", "ar", { send })).toContain("<bdi>2026-01-15 10:30 (UTC)</bdi>");
  });

  it("the English text stays the same", async () => {
    const html = await render(OdooPanel, "odoo-connector", "en", { send, order: link });
    expect(html.replace(/<\/?bdi>/g, "")).toContain(translatePluginMessage("odoo-connector", "order.invoice", { ...invoice, state: "paid" } as never, "en"));
  });
});
