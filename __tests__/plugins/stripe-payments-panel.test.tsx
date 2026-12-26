import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LOCALES, type Locale } from "@nextcrm/plugin-sdk";
import { translatePluginMessage } from "@/lib/plugins/i18n";
import { FakeStripe, testKey } from "@/plugins/stripe-payments/__tests__/fake-stripe";
import { invoiceRow, plugin, setup } from "@/plugins/stripe-payments/__tests__/helpers";

global.React = React;

async function panel(t: ReturnType<typeof setup>, locale: Locale = "en") {
  t.ctx.t = (key, params) => translatePluginMessage(plugin.id, key, params, locale);
  const element = await plugin.extensions.invoicePanels[0].component({ invoiceId: "inv-1", ctx: t.ctx, actionButton: ({ action, label }) => <button data-action={action}>{label}</button> });
  return renderToStaticMarkup(<>{element}</>);
}

describe("the panel Online payment", () => {
  it("offers a link for what is owed", async () => {
    const html = await panel(setup());
    expect(html).toContain('<button data-action="create-link">Create payment link</button>');
    expect(html).toContain("<bdi>1210.00 EUR</bdi>");
    expect(html).toContain("Test mode");
  });

  it("shows the link to copy, and never the key", async () => {
    const t = setup();
    await t.create();
    const html = await panel(t);
    expect(html).toContain(`value="${t.stripe.links[0].url}"`);
    expect(html).toContain("Copy link");
    expect(html).not.toContain("create-link");
    expect(html).not.toContain(t.key);
  });

  it("does not show a link for another amount", async () => {
    const t = setup();
    await t.create();
    t.invoice.balanceDue = "1000.00";
    const html = await panel(t);
    expect(html).not.toContain(t.stripe.links[0].url);
    expect(html).toContain("The amount owed has changed");
    expect(html).toContain("create-link");
  });

  it.each(["test", "live"] as const)("does not offer a link after a change to a %s key of another account", async (mode) => {
    const t = setup();
    await t.create();
    t.useKey(testKey(mode), new FakeStripe(""));
    for (const step of [async () => {}, t.check]) {
      await step();
      const html = await panel(t);
      expect(html).not.toContain(t.stripe.links[0].url);
      expect(html).toContain("create-link");
    }
  });

  it("offers it again once the new key was seen to reach it", async () => {
    const t = setup();
    await t.create();
    t.useKey(testKey());
    await t.check();
    expect(await panel(t)).toContain(t.stripe.links[0].url);
  });

  it("says why there is no link", async () => {
    expect(await panel(setup(undefined, { key: null }))).toContain("An administrator has to enter the Stripe key");
    const yen = await panel(setup([invoiceRow({ currency: "JPY", balanceDue: "10.50" })]));
    expect(yen).toContain("Stripe cannot charge 10.50 JPY");
    expect(yen).not.toContain("create-link");
  });

  it("is not there while the plugin is off or nothing is owed", async () => {
    expect(await panel(setup(undefined, { enabled: false }))).toBe("");
    expect(await panel(setup([invoiceRow({ balanceDue: "0.00" })]))).toBe("");
  });
});

it.each(LOCALES)("every text can be shown in %s", (locale) => {
  const params = { number: "2026-001", amount: "1210.00 EUR", overpaid: "5.00 EUR", payment: "pi_1", reason: "R", status: "S", error: "E", invoices: "I" };
  const keys = (node: object, path = ""): string[] => Object.entries(node).flatMap(([k, v]) => (typeof v === "string" ? [`${path}${k}`] : keys(v, `${path}${k}.`)));
  const en = jest.requireActual("@/plugins/stripe-payments/messages/en.json");
  const own = jest.requireActual(`@/plugins/stripe-payments/messages/${locale}.json`);
  expect(keys(own)).toEqual(keys(en));
  const at = (messages: object, key: string) => key.split(".").reduce<any>((node, part) => node[part], messages) as string;
  for (const key of keys(en)) {
    const shown = translatePluginMessage(plugin.id, key, params, locale);
    expect(shown).not.toBe(`${plugin.id}:${key}`);
    const names = (text: string) => Array.from(new Set(text.match(/\{\w+\}/g) ?? [])).sort();
    expect([key, names(at(own, key))]).toEqual([key, names(at(en, key))]);
  }
});
