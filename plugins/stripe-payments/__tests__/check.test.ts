import { PaymentRefusedError, type PaymentRefusal } from "@nextcrm/plugin-sdk";
import { error } from "./fake-stripe";
import { invoiceRow, setup } from "./helpers";

afterEach(() => jest.useRealTimers());

/** An invoice of 1210 EUR with a link the customer paid */
async function paidLink(...args: Parameters<typeof setup>) {
  const t = setup(...args);
  await t.create();
  return { ...t, session: t.stripe.pay() };
}

describe("the check every 15 minutes", () => {
  it("records what Stripe reports as paid, with the time of the charge", async () => {
    const t = setup();
    await t.create();
    t.stripe.now = () => 1_782_000_000; // 2026-06-21
    const session = t.stripe.pay();
    await t.check();
    expect(t.recordPayment.mock.calls).toEqual([[{
      invoiceId: "inv-1", externalId: session.payment_intent, amount: "1210.00", currency: "EUR", paidAt: new Date("2026-06-21T00:00:00Z"), method: "Card",
    }]]);
    expect(t.invoice).toMatchObject({ status: "PAID", paidTotal: "1210.00" });
    expect(t.mails).toEqual([]);
  });

  it("records nothing for a page that was only opened or is not paid yet", async () => {
    const t = setup();
    await t.create();
    t.stripe.open();
    Object.assign(t.stripe.open(), { status: "expired" });
    Object.assign(t.stripe.open(), { status: "complete", payment_status: "unpaid", payment_intent: "pi_waiting" });
    t.stripe.charges.push({ id: "ch_waiting", status: "succeeded", payment_intent: "pi_waiting", created: t.stripe.now() });
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    expect(t.stripe.links[0].active).toBe(true);
  });

  it("records once, however often it runs", async () => {
    const t = await paidLink();
    await Promise.all([t.check(), t.check()]);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
  });

  it("finds the payment on a later page", async () => {
    const t = setup();
    await t.create();
    const first = t.stripe.open();
    for (let i = 0; i < 250; i++) t.stripe.open();
    t.stripe.pay(first);
    await t.check();
    expect(t.stripe.calls("GET /checkout/sessions")).toHaveLength(3);
    expect(t.invoice.status).toBe("PAID");
  });

  it("does not trust metadata: a payment that names another invoice is recorded nowhere", async () => {
    const t = await paidLink([invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })]);
    t.session.metadata.invoiceId = "inv-2";
    await t.check();
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    expect(t.mails).toEqual([{ roles: ["admin"], subject: "Payment for invoice 2026-001 was not recorded", text: expect.stringContaining(`1210.00 EUR`) }]);
    expect(t.mails[0].text).toContain("the invoice number at Stripe does not match the payment link");
    expect(t.mails[0].text).toContain(t.session.payment_intent);
    // The link is used up, so it is not offered any more, although the invoice still owes the same
    expect(await t.create()).toBe("Payment link created");
  });

  it("asks only for the pages of its own links, so another shop on the same account does not matter", async () => {
    const t = setup();
    await t.create();
    t.stripe.links.push({ id: "plink_shop", active: true, amount: 121000, currency: "eur", limit: 1, metadata: { invoiceId: "inv-1" } });
    t.stripe.pay();
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
  });

  it("records a zero-decimal currency in full", async () => {
    const t = await paidLink([invoiceRow({ currency: "JPY", grandTotal: "5000.00", balanceDue: "5000.00" })]);
    expect(t.session.amount_total).toBe(5000);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledWith(expect.objectContaining({ amount: "5000.00", currency: "JPY" }));
  });
});

describe("a link nobody should pay any more", () => {
  it.each([
    ["the debt changed", (t: ReturnType<typeof setup>) => Object.assign(t.invoice, { balanceDue: "1000.00", status: "PARTIALLY_PAID" })],
    ["the invoice was cancelled", (t: ReturnType<typeof setup>) => Object.assign(t.invoice, { status: "CANCELLED" })],
    ["the invoice was paid another way", (t: ReturnType<typeof setup>) => Object.assign(t.invoice, { balanceDue: "0.00", status: "PAID" })],
    ["online payments were switched off", (t: ReturnType<typeof setup>) => { t.ctx.settings.enabled = false; }],
  ])("is switched off when %s", async (_, change) => {
    const t = setup();
    await t.create();
    await t.check();
    expect(t.stripe.links[0].active).toBe(true);
    change(t);
    await t.check();
    expect(t.stripe.links[0].active).toBe(false);
  });

  it("is still watched for the customer who was on its page, and is forgotten after that", async () => {
    const t = setup();
    await t.create();
    const page = t.stripe.open();
    Object.assign(t.invoice, { balanceDue: "1000.00", paidTotal: "210.00", status: "PARTIALLY_PAID" });
    await t.check(); // off
    await t.check();
    t.stripe.pay(page);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toMatchObject([{ subject: "Invoice 2026-001 is overpaid" }]);
    t.stripe.requests.length = 0;
    await t.check();
    expect(t.stripe.calls("GET /checkout/sessions")).toEqual([]);
  });

  it("is paid while the check switches it off: the next check records it", async () => {
    const t = setup();
    await t.create();
    const page = t.stripe.open();
    t.invoice.balanceDue = "1000.00";
    // After the check read the sessions, before the link is off
    t.stripe.fail = (call) => { if (call.startsWith("POST /payment_links/")) { t.stripe.fail = null; t.stripe.pay(page); } };
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
  });

  it("does not come back when a person deleted the payment", async () => {
    const t = await paidLink();
    await t.check();
    Object.assign(t.invoice, { balanceDue: "1210.00", paidTotal: "0.00", status: "SENT" });
    t.recordPayment.mockResolvedValue({ status: "deleted", paymentId: "p", overpaid: "0.00" });
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toEqual([]);
    expect(await t.create()).toBe("Payment link created"); // the customer can pay again
  });
});

describe("alerts", () => {
  it.each([
    ["250.00", "Invoice 2026-001 is overpaid", "overpaid by 250.00 EUR"],
    [null, "Check the payments of invoice 2026-001", "cannot tell whether the invoice is overpaid"],
  ])("overpaid %s is told once", async (overpaid, subject, text) => {
    const t = await paidLink();
    t.recordPayment.mockResolvedValue({ status: "recorded", paymentId: "p", overpaid });
    await t.check();
    await t.check();
    expect(t.mails).toEqual([{ roles: ["admin"], subject, text: expect.stringContaining(text) }]);
  });

  it.each<PaymentRefusal>(["invalid_input", "not_found", "not_payable", "wrong_currency", "external_id_used"])("a payment refused with %s is told once and never tried again", async (code) => {
    const t = await paidLink();
    t.recordPayment.mockRejectedValue(new PaymentRefusedError(code, "secret detail"));
    // Not even when the mail cannot be sent
    const notify = t.ctx.notify;
    t.ctx.notify = async () => { throw new Error("Resend is down"); };
    await t.check();
    t.ctx.notify = notify;
    await t.check();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toMatchObject([{ subject: "Payment for invoice 2026-001 was not recorded" }]);
    expect(t.mails[0].text).not.toMatch(/secret detail|undefined/);
  });

  it("an alert is not lost when the payment was recorded and the server stopped", async () => {
    const t = await paidLink();
    t.recordPayment.mockResolvedValueOnce({ status: "recorded", paymentId: "p", overpaid: "5.00" });
    const set = jest.spyOn(t.ctx.store, "set").mockRejectedValueOnce(new Error("connection lost"));
    await t.check();
    expect(t.mails).toEqual([]);
    set.mockRestore();
    t.recordPayment.mockResolvedValueOnce({ status: "already_recorded", paymentId: "p", overpaid: "5.00" });
    await t.check();
    expect(t.mails).toMatchObject([{ subject: "Invoice 2026-001 is overpaid" }]);
  });

  it("a refund and a dispute are told once and change nothing", async () => {
    const t = await paidLink();
    await t.check();
    const paid = { ...t.invoice };
    t.stripe.refund(t.session, 5000);
    t.stripe.dispute(t.session);
    // Of another shop on the same account
    t.stripe.refunds.push({ id: "re_shop", payment_intent: "pi_shop", amount: 1, currency: "eur", status: "succeeded", created: t.stripe.now() });
    await t.check();
    await t.check();
    t.mails.sort((a, b) => a.subject.localeCompare(b.subject));
    expect(t.mails).toMatchObject([
      { roles: ["admin"], subject: "Disputed payment for invoice 2026-001", text: expect.stringContaining("reason: fraudulent") },
      { roles: ["admin"], subject: "Refund for invoice 2026-001", text: expect.stringContaining("50.00 EUR") },
    ]);
    expect(t.mails).toHaveLength(2);
    expect(t.invoice).toEqual(paid);
    expect(t.stripe.calls("POST")).toHaveLength(2); // the link: created, switched off
  });

  it("a refund among more than 100 is found, also weeks after the payment", async () => {
    jest.useFakeTimers({ now: Date.now(), doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] });
    const t = await paidLink();
    await t.check();
    jest.setSystemTime(Date.now() + 40 * 86_400_000);
    await t.check();
    t.stripe.refund(t.session);
    for (let i = 0; i < 150; i++) t.stripe.refunds.push({ id: `re_${i}`, payment_intent: `pi_${i}`, amount: 1, currency: "eur", status: "succeeded", created: t.stripe.now() });
    await t.check();
    expect(t.mails).toMatchObject([{ subject: "Refund for invoice 2026-001" }]);
  });

  it("a refund is told although its payment was not known yet when it was made", async () => {
    jest.useFakeTimers({ now: Date.now(), doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] });
    const t = await paidLink();
    t.stripe.refund(t.session);
    t.stripe.fail = (call) => (call === "GET /checkout/sessions" ? error(500, "api_error", "Oops") : undefined);
    for (let i = 0; i < 10; i++) { await t.check(); jest.setSystemTime(Date.now() + 900_000); }
    t.stripe.fail = null;
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toMatchObject([{ subject: "Refund for invoice 2026-001" }]);
  });
});

describe("errors", () => {
  it.each([
    ["the connection is lost", () => { throw new Error("ECONNRESET"); }],
    ["Stripe answers 429", () => error(429, "rate_limit", "Slow down")],
    ["Stripe answers 500", () => error(500, "api_error", "Oops")],
  ])("%s: the payment is recorded by the next check, and other invoices now", async (_, fail) => {
    const t = setup([invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })]);
    await t.create();
    await t.create("inv-2");
    for (const link of t.stripe.links) t.stripe.pay(t.stripe.open(link));
    t.stripe.fail = (_call, params) => (params.payment_link === t.stripe.links[0].id ? fail() : undefined);
    await t.check();
    expect(t.recordPayment.mock.calls.map(([p]) => p.invoiceId)).toEqual(["inv-2"]);
    t.stripe.fail = null;
    await t.check();
    expect(t.recordPayment.mock.calls.map(([p]) => p.invoiceId)).toEqual(["inv-2", "inv-1"]);
    expect(t.mails).toEqual([]);
  });

  it("a database error is tried again, and its text is in no log of the plugin", async () => {
    const t = await paidLink();
    t.recordPayment.mockRejectedValueOnce(new Error("SELECT secret FROM"));
    await t.check();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(2);
    expect(t.invoice.status).toBe("PAID");
    expect(JSON.stringify(t.logged)).not.toContain("SELECT");
    expect(t.mails).toEqual([]);
  });

  it("a key that stopped working is told once, and again only after it worked in between", async () => {
    const t = await paidLink();
    const off = () => error(401, "api_key_expired", "Expired API Key provided");
    t.stripe.fail = off;
    await t.check();
    await t.check();
    expect(t.mails).toEqual([{ roles: ["admin"], subject: "Card payments are not being checked", text: expect.stringContaining("Stripe answered 401, api_key_expired") }]);
    t.stripe.fail = null;
    await t.check();
    expect(t.invoice.status).toBe("PAID");
    t.stripe.fail = off;
    await t.check();
    expect(t.mails).toHaveLength(2);
  });

  it("does nothing without a key", async () => {
    const t = setup(undefined, { key: null });
    await t.check();
    expect(t.stripe.requests).toEqual([]);
  });
});
