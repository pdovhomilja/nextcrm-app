import { error, FakeStripe, testKey } from "./fake-stripe";
import { invoiceRow, plugin, setup } from "./helpers";

const creditNote = (more: object) => invoiceRow({ id: "cn-1", type: "CREDIT_NOTE", originalInvoiceId: "inv-1", ...more });

describe("the payment link", () => {
  it("asks for what is owed, once, by card", async () => {
    const { stripe, create } = setup();
    expect(await create()).toBe("Payment link created");
    expect(stripe.calls("POST")).toEqual([{ call: "POST /payment_links", params: {
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "eur",
      "line_items[0][price_data][unit_amount]": "121000",
      "line_items[0][price_data][product_data][name]": "Invoice 2026-001",
      "restrictions[completed_sessions][limit]": "1",
      "payment_method_types[0]": "card",
      "metadata[invoiceId]": "inv-1",
      "metadata[invoiceNumber]": "2026-001",
    } }]);
  });

  it("leaves out credit notes, which the balance does not", async () => {
    const { stripe, create } = setup([invoiceRow(), creditNote({ grandTotal: "210.55" })]);
    await create();
    expect(stripe.links[0]).toMatchObject({ amount: 99945 });
  });

  it.each([
    ["a credit note in another currency", [invoiceRow(), creditNote({ currency: "CZK", grandTotal: "10.00" })]],
    ["nothing owed", [invoiceRow({ status: "PAID", paidTotal: "1210.00", balanceDue: "0.00" })]],
    ["a cancelled invoice", [invoiceRow({ status: "CANCELLED" })]],
    ["a deleted invoice", []],
  ])("is not created with %s, and says why", async (_, rows) => {
    const { stripe, create } = setup(rows);
    await expect(create()).rejects.toThrow("Nothing is owed on this invoice, or a credit note is in another currency");
    expect(stripe.requests).toEqual([]);
  });

  it("is not created for an amount Stripe cannot charge", async () => {
    const { stripe, create } = setup([invoiceRow({ currency: "JPY", balanceDue: "500.50" })]);
    await expect(create()).rejects.toThrow("Stripe cannot charge 500.50 JPY");
    expect(stripe.requests).toEqual([]);
  });

  it("is not created while the plugin is switched off or has no key", async () => {
    await expect(setup(undefined, { enabled: false }).create()).rejects.toThrow("switched off");
    await expect(setup(undefined, { key: null }).create()).rejects.toThrow("has to enter the Stripe key");
  });

  it("is one, also after a double click", async () => {
    const { stripe, create } = setup();
    const clicks = await Promise.allSettled([create(), create(), create()]);
    expect(clicks.filter((c) => c.status === "fulfilled")).toHaveLength(1);
    expect(clicks.filter((c) => c.status === "rejected").map((c) => String((c as PromiseRejectedResult).reason))).toEqual([
      expect.stringContaining("is just being created"), expect.stringContaining("is just being created"),
    ]);
    expect(await create()).toBe("This invoice already has a payment link");
    expect(stripe.links).toHaveLength(1);
  });

  it("is replaced when the amount owed changed: the old one is off before the new one exists", async () => {
    const { stripe, create, invoice } = setup();
    await create();
    Object.assign(invoice, { balanceDue: "1000.00", status: "PARTIALLY_PAID" });
    await create();
    expect(stripe.links).toMatchObject([{ amount: 121000, active: false }, { amount: 100000, active: true }]);
    expect(stripe.calls("POST").map((r) => r.call)).toEqual(["POST /payment_links", `POST /payment_links/${stripe.links[0].id}`, "POST /payment_links"]);
  });

  it("is not replaced when the customer has just paid the old one", async () => {
    const { stripe, create, check, invoice, recordPayment } = setup();
    await create();
    const page = stripe.open();
    Object.assign(invoice, { balanceDue: "1000.00", status: "PARTIALLY_PAID", paidTotal: "210.00" });
    stripe.pay(page);
    await expect(create()).rejects.toThrow("already paid with the previous link");
    expect(recordPayment).not.toHaveBeenCalled(); // only the check records
    expect(stripe.links).toHaveLength(1);
    await check();
    expect(recordPayment).toHaveBeenCalledTimes(1);
    expect(invoice).toMatchObject({ paidTotal: "1420.00", status: "PAID" });
  });

  it("can be created again after Stripe did not answer, and the lock is gone", async () => {
    const { stripe, create } = setup();
    stripe.fail = () => { throw new Error("socket hang up"); };
    await expect(create()).rejects.toThrow("Stripe could not be reached");
    stripe.fail = () => error(500, "api_error", "Oops");
    await expect(create()).rejects.toThrow("Stripe could not be reached");
    stripe.fail = null;
    await create();
    expect(stripe.links).toHaveLength(1);
  });

  it("is not replaced when the old one could not be switched off", async () => {
    const { stripe, create, invoice } = setup();
    await create();
    invoice.balanceDue = "1000.00";
    stripe.fail = (call) => (call.startsWith("POST /payment_links/") ? error(503, "api_error", "Oops") : undefined);
    await expect(create()).rejects.toThrow("Stripe could not be reached");
    expect(stripe.links).toHaveLength(1);
  });

  it("is one, also when the answer of Stripe got lost", async () => {
    const { stripe, create, invoice } = setup();
    stripe.loseAnswer = true;
    await expect(create()).rejects.toThrow("Stripe could not be reached");
    await create();
    expect(stripe.links).toHaveLength(1);
    // Later links are new ones, also for the same amount
    invoice.balanceDue = "1000.00";
    await create();
    invoice.balanceDue = "1210.00";
    await create();
    expect(stripe.links.map((l) => [l.amount, l.active])).toEqual([[121000, false], [100000, false], [121000, true]]);
  });

  it("is one, also when it could not be stored", async () => {
    const { stripe, create, ctx } = setup();
    const { set } = ctx.store;
    ctx.store.set = async (key, value) => { if (key.startsWith("link:")) throw new Error("connection lost"); return set(key, value); };
    await expect(create()).rejects.toThrow("connection lost");
    ctx.store.set = set;
    expect(await create()).toBe("Payment link created");
    expect(stripe.links).toHaveLength(1);
  });

  it("can be created for another amount after a lost answer", async () => {
    const { stripe, create, invoice } = setup();
    stripe.loseAnswer = true;
    await expect(create()).rejects.toThrow();
    invoice.balanceDue = "1000.00";
    expect(await create()).toBe("Payment link created");
  });

  it("is not created when the amount owed changed while Stripe was asked", async () => {
    const { stripe, create, invoice } = setup();
    await create();
    invoice.balanceDue = "1000.00";
    stripe.fail = (call) => { if (call === "GET /checkout/sessions") invoice.balanceDue = "400.00"; };
    await expect(create()).rejects.toThrow("The amount owed has just changed. Try again.");
    expect(stripe.links).toHaveLength(1);
    stripe.fail = null;
    await create();
    expect(stripe.links[1].amount).toBe(40000);
  });

  it("is created anew when the old one belongs to another account, and admins are told", async () => {
    const t = setup();
    await t.create();
    t.invoice.balanceDue = "1000.00";
    const other = t.useKey(testKey(), new FakeStripe(""));
    expect(await t.create()).toBe("Payment link created");
    expect(other.links).toMatchObject([{ amount: 100000 }]);
    await t.check();
    await t.check();
    expect(t.mails).toMatchObject([{ text: expect.stringContaining("2026-001 (test)") }]);
  });

  it("stays the same one under a new key of the same account", async () => {
    const t = setup();
    await t.create();
    t.useKey(testKey());
    expect(await t.create()).toBe("This invoice already has a payment link");
    expect(t.stripe.links).toHaveLength(1);
  });

  it("is switched off when the plugin is removed, and admins are told about the rest", async () => {
    const { stripe, create, ctx, mails, useKey, key } = setup([invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })]);
    await create();
    await create("inv-2");
    stripe.fail = (call) => (call.endsWith(stripe.links[0].id) ? error(500, "api_error", "Oops") : undefined);
    await plugin.onUninstall!(ctx);
    expect(stripe.links.map((l) => l.active)).toEqual([true, false]); // one failure does not stop the others
    expect(mails).toEqual([{ roles: ["admin"], subject: "Payment links are still active", text: expect.stringContaining(": 2026-001 (test)\n") }]);
    // The other mode, and no key at all
    useKey(testKey("live"), new FakeStripe(""));
    await plugin.onUninstall!(ctx);
    delete ctx.secrets.apiKey;
    await plugin.onUninstall!(ctx);
    expect(mails.map((m) => m.text.includes("2026-001 (test)"))).toEqual([true, true, true]);
    // Nothing left: no mail
    stripe.fail = null;
    useKey(key!);
    await plugin.onUninstall!(ctx);
    expect(mails).toHaveLength(3);
  });

  it("of test mode is out of the way after the change to live mode", async () => {
    const { create, useKey } = setup();
    await create();
    const live = useKey(testKey("live"), new FakeStripe(""));
    expect(await create()).toBe("Payment link created");
    expect(live.links).toHaveLength(1);
  });
});

describe("the key", () => {
  it("must be a restricted one", () => {
    const { apiKey } = plugin.secrets.shape;
    expect(apiKey.safeParse(testKey("live")).success).toBe(true);
    for (const bad of [testKey().replace("rk_", "sk_"), `${testKey()}\n`, "rk_live_"]) expect(apiKey.safeParse(bad).success).toBe(false);
  });

  it("is in no message or log, also when Stripe quotes it", async () => {
    const { stripe, ctx, create, check, logged, mails, key } = setup();
    await create();
    stripe["key"] = "another";
    await check();
    const failed = await create().catch((e) => e);
    expect(mails).toHaveLength(1);
    expect(JSON.stringify([logged, mails, await ctx.store.list(), await setup(undefined, { key }).create().catch(String), String(failed)])).not.toContain(key);
  });

  it("lacks a permission: the log names it", async () => {
    const { stripe, create, logged } = setup();
    stripe.fail = () => error(403, "", "The provided key 'rk_test_***abc' does not have the required permissions. Having 'payment_links_write' would allow this request.");
    await expect(create()).rejects.toThrow("Stripe refused the request");
    expect(JSON.stringify(logged)).toContain("Stripe answered 403, the key needs payment_links_write");
    expect(JSON.stringify(logged)).not.toContain("rk_test");
  });
});

it("is off after the installation and asks for no more than it needs", () => {
  expect(plugin.settings.parse({})).toEqual({ enabled: false });
  expect(plugin.permissions).toEqual(["http", "invoices:read", "payments:create", "notify"]);
});
