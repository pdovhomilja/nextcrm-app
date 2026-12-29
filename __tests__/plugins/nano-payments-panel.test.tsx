import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LOCALES, type Locale } from "@nextcrm/plugin-sdk";
import { translatePluginMessage } from "@/lib/plugins/i18n";
import { ACCOUNT, NODE_URL, plugin, setup } from "@/plugins/nano-payments/__tests__/helpers";
import { pow10 } from "@/plugins/nano-payments/nano";

global.React = React;

async function panel(t: ReturnType<typeof setup>, locale: Locale = "en") {
  t.ctx.t = (key, params) => translatePluginMessage(plugin.id, key, params, locale);
  const element = await plugin.extensions.invoicePanels[0].component({ invoiceId: "inv-1", ctx: t.ctx, actionButton: ({ action, label }) => <button data-action={action}>{label}</button> });
  return renderToStaticMarkup(<>{element}</>);
}

describe("the panel Payment in Nano (XNO)", () => {
  it("offers a quote for what is owed", async () => {
    const html = await panel(setup());
    expect(html).toContain('<button data-action="create-quote">Quote in XNO</button>');
    expect(html).toContain("<bdi>1210.00 EUR</bdi>");
  });

  it("shows the account, the exact amount and the payment link, and never the node", async () => {
    const t = setup();
    await t.create();
    const html = await panel(t);
    expect(html).toContain("<bdi>1512.500001 XNO</bdi>");
    expect(html).toContain(`value="${ACCOUNT}"`);
    expect(html).toContain(`value="nano:${ACCOUNT}?amount=${BigInt(1512500001) * pow10(24)}"`);
    expect(html).toContain(" UTC. ");
    expect(html).not.toContain("create-quote");
    expect(html).not.toContain(NODE_URL);
  });

  it("offers a new quote when the amount owed changed", async () => {
    const t = setup();
    await t.create();
    t.invoice.balanceDue = "1000.00";
    const html = await panel(t);
    expect(html).not.toContain("1512.500001");
    expect(html).toContain("The amount owed has changed");
    expect(html).toContain("create-quote");
  });

  it("says what is missing before an administrator set it up, and is hidden when off or when nothing is owed", async () => {
    expect(await panel(setup(undefined, { nodeUrl: null }))).toContain("has to enter the Nano account and the node");
    expect(await panel(setup(undefined, { enabled: false }))).toBe("");
    const paid = setup();
    paid.invoice.balanceDue = "0.00";
    expect(await panel(paid)).toBe("");
  });

  it.each(LOCALES)("renders in %s", async (locale) => {
    const t = setup();
    expect(await panel(t, locale)).toContain('data-action="create-quote"');
    await t.create();
    expect(await panel(t, locale)).toContain("1512.500001 XNO");
  });
});
