import { PaymentRefusedError, type PaymentRefusal } from "@nextcrm/plugin-sdk";
import { error, FakeStripe, testKey } from "./fake-stripe";
import { invoiceRow, setup } from "./helpers";

const MINUTE = 60_000;
/** Stops the clock; `later` moves it on */
const stopClock = () => { jest.useFakeTimers({ now: Date.now(), doNotFake: ["nextTick", "setImmediate", "queueMicrotask", "performance"] }); };
const later = (minutes: number) => jest.setSystemTime(Date.now() + minutes * MINUTE);
const down = () => error(503, "api_error", "Oops");
const twoInvoices = () => [invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })];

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
    t.invoice.balanceDue = "1000.00";
    await t.check(); // off, now all its pages are read
    t.stripe.pay(first);
    t.stripe.requests.length = 0;
    await t.check();
    expect(t.stripe.calls("GET /checkout/sessions")).toHaveLength(3);
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
  });

  it("does not trust metadata: a payment that names another invoice is recorded nowhere", async () => {
    const t = await paidLink([invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })]);
    t.session.metadata.invoiceId = "inv-2";
    await t.check();
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    expect(t.mails).toEqual([{ roles: ["admin"], subject: "Payment for invoice 2026-001 was not recorded", text: expect.stringContaining(`1210.00 EUR`) }]);
    expect(t.mails[0].text).toContain("the invoice at Stripe does not match the payment link");
    expect(t.mails[0].text).toContain(t.session.payment_intent);
    // The link is used up, so it is not offered any more, although the invoice still owes the same
    expect(await t.create()).toBe("Payment link created");
  });

  it("a payment without metadata goes the same way", async () => {
    const t = await paidLink();
    t.session.metadata = null;
    await t.check();
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    expect(t.mails).toMatchObject([{ subject: "Payment for invoice 2026-001 was not recorded" }]);
  });

  it("asks Stripe only for finished visits while the link can be paid", async () => {
    const t = setup();
    await t.create();
    for (let i = 0; i < 250; i++) t.stripe.open();
    await t.check();
    expect(t.stripe.calls("GET /checkout/sessions").map((r) => r.params)).toEqual([{ payment_link: t.stripe.links[0].id, status: "complete", limit: "100" }]);
  });

  it("stops before its lock ends, and the next check goes on where it stopped", async () => {
    stopClock();
    const t = setup([1, 2, 3].map((n) => invoiceRow({ id: `inv-${n}`, number: `2026-00${n}` })));
    for (const n of [1, 2, 3]) await t.create(`inv-${n}`);
    for (const link of t.stripe.links) t.stripe.pay(t.stripe.open(link));
    let slow = true;
    t.stripe.fail = (call) => { if (slow && call === "GET /checkout/sessions") later(11); };
    for (const n of [1, 2, 3]) {
      await t.check();
      expect(t.recordPayment).toHaveBeenCalledTimes(n);
      expect(await t.ctx.store.get("checking")).toBeNull();
      later(1);
    }
    slow = false;
    expect(new Set(t.recordPayment.mock.calls.map(([p]) => p.invoiceId)).size).toBe(3);
    expect(t.mails).toEqual([]);
  });

  it("does not take away the lock of the next check when it lasted too long", async () => {
    stopClock();
    const t = setup();
    await t.create();
    t.stripe.fail = (call) => { if (call === "GET /disputes") later(20); };
    const remove = jest.spyOn(t.ctx.store, "delete");
    await t.check();
    expect(remove).not.toHaveBeenCalledWith("checking");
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
    expect(t.stripe.links.map((l) => l.active)).toEqual([false, true]);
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
    const { set } = t.ctx.store;
    t.ctx.store.set = async (key, value) => { if (key.startsWith("alert:")) throw new Error("connection lost"); return set(key, value); };
    await t.check();
    expect(t.mails).toEqual([]);
    t.ctx.store.set = set;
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

  it("a refund made during a long outage is told after it", async () => {
    stopClock();
    const t = await paidLink();
    await t.check();
    t.stripe.fail = down;
    t.stripe.refund(t.session);
    for (let i = 0; i < 6; i++) { later(15); await t.check(); }
    t.stripe.fail = null;
    await t.check();
    expect(t.mails).toMatchObject([{ subject: "Refund for invoice 2026-001" }]);
  });

  it("a refund among more than 100 is found, also weeks after the payment", async () => {
    stopClock();
    const t = await paidLink();
    await t.check();
    jest.setSystemTime(Date.now() + 40 * 86_400_000);
    await t.check();
    t.stripe.refund(t.session);
    for (let i = 0; i < 150; i++) t.stripe.refunds.push({ id: `re_${i}`, payment_intent: `pi_${i}`, amount: 1, currency: "eur", status: "succeeded", created: t.stripe.now() });
    await t.check();
    expect(t.mails).toMatchObject([{ subject: "Refund for invoice 2026-001" }]);
  });

  it.each(["refund", "dispute"] as const)("a %s is told although its payment became known only days later", async (kind) => {
    stopClock();
    const t = await paidLink();
    t.stripe[kind](t.session);
    t.stripe.fail = (call) => (call === "GET /checkout/sessions" ? down() : undefined);
    for (let i = 0; i < 10; i++) { await t.check(); later(12 * 60); }
    // The first look at it fails as well
    t.stripe.fail = (_call, params) => (params.payment_intent && _call !== "GET /charges" ? down() : undefined);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    t.stripe.fail = null;
    t.mails.length = 0;
    await t.check();
    await t.check();
    expect(t.mails).toMatchObject([{ subject: kind === "refund" ? "Refund for invoice 2026-001" : "Disputed payment for invoice 2026-001" }]);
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

  it("a key that stopped working is told once, and again the next day after it worked in between", async () => {
    stopClock();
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
    later(24 * 60 + 1);
    await t.check();
    expect(t.mails).toHaveLength(2);
  });

  it.each([
    ["Stripe is down", (t: ReturnType<typeof setup>) => { t.stripe.fail = down; }, "Stripe answered 503"],
    ["the database fails", (t: ReturnType<typeof setup>) => { t.recordPayment.mockRejectedValue(new TypeError("SELECT secret FROM")); }, "2026-001: TypeError"],
    ["a paid session has no charge", (t: ReturnType<typeof setup>) => { t.stripe.charges = []; }, "Stripe has no charge for payment pi_"],
  ])("%s: told once after two hours, not before", async (_, breakIt, text) => {
    stopClock();
    const t = await paidLink();
    breakIt(t);
    for (let minutes = 0; minutes < 120; minutes += 15) { await t.check(); later(15); }
    expect(t.mails).toEqual([]);
    for (let i = 0; i < 20; i++) { await t.check(); later(15); }
    for (let day = 0; day < 5; day++) { await t.check(); later(24 * 60); }
    expect(t.mails).toEqual([{ roles: ["admin"], subject: "Card payments are not being checked", text: expect.stringContaining(text) }]);
    expect(t.mails[0].text).not.toContain("SELECT");
  });

  it("an outage with changing errors is one problem", async () => {
    stopClock();
    const t = setup();
    await t.create();
    for (let i = 0; i < 30; i++) { t.stripe.fail = i % 2 ? down : () => error(500, "api_error", "Oops"); await t.check(); later(15); }
    expect(t.mails).toHaveLength(1);
  });

  it("an outage that was told does not hide a key that is refused after it", async () => {
    stopClock();
    const t = setup();
    await t.create();
    t.stripe.fail = down;
    for (let i = 0; i < 10; i++) { await t.check(); later(15); }
    expect(t.mails).toHaveLength(1);
    t.stripe.fail = () => error(401, "api_key_expired", "Expired");
    await t.check();
    await t.check();
    expect(t.mails).toHaveLength(2);
    expect(t.mails[1].text).toContain("Stripe answered 401, api_key_expired");
  });

  it("an outage that ends before two hours is not told", async () => {
    stopClock();
    const t = setup();
    await t.create();
    t.stripe.fail = down;
    for (let i = 0; i < 8; i++) { await t.check(); later(15); }
    t.stripe.fail = null;
    await t.check();
    expect(t.mails).toEqual([]);
  });

  it("short outages one after another are not told", async () => {
    stopClock();
    const t = setup();
    await t.create();
    for (let i = 0; i < 20; i++) { t.stripe.fail = i % 2 ? down : null; await t.check(); later(15); }
    expect(t.mails).toEqual([]);
  });

  it("a link that always fails does not hide a new problem, and is not told again", async () => {
    stopClock();
    const t = setup(twoInvoices());
    await t.create();
    await t.create("inv-2");
    const broken = t.stripe.links[0].id;
    const one = (_call: string, params: Record<string, string>) => (params.payment_link === broken ? error(400, "parameter_invalid", "Oops") : undefined);
    t.stripe.fail = one;
    for (let i = 0; i < 3; i++) { await t.check(); later(15); }
    expect(t.mails).toMatchObject([{ text: expect.stringContaining("2026-001: Stripe answered 400") }]);
    t.stripe.fail = () => error(401, "api_key_expired", "Expired");
    for (let i = 0; i < 3; i++) { await t.check(); later(15); }
    expect(t.mails).toHaveLength(2);
    expect(t.mails[1].text).toContain("Stripe answered 401, api_key_expired");
    // An outage on top, after the key works again
    t.stripe.fail = one;
    await t.check();
    const told = t.mails.length;
    t.stripe.fail = (call, params) => one(call, params) ?? down();
    for (let i = 0; i < 20; i++) { await t.check(); later(15); }
    expect(t.mails).toHaveLength(told + 1);
    expect(t.mails[told].text).toContain("Stripe answered 503");
  });

  it.each([
    ["is refused", () => error(401, "api_key_expired", "Expired"), 1],
    ["is down for more than two hours", down, 10],
  ])("a problem that comes and goes (Stripe %s) is mailed once a day, a new one at once", async (_, fail, checks) => {
    stopClock();
    const t = setup();
    await t.create();
    for (let minutes = 0; minutes < 23 * 60; ) {
      for (const broken of [true, false]) {
        t.stripe.fail = broken ? fail : null;
        for (let i = 0; i < checks; i++) { await t.check(); later(15); minutes += 15; }
      }
    }
    expect(t.mails).toHaveLength(1);
    t.stripe.fail = () => error(403, "", "Having 'dispute_read' would allow this request");
    await t.check();
    expect(t.mails).toHaveLength(2);
    later(24 * 60);
    t.stripe.fail = null;
    await t.check();
    t.stripe.fail = fail;
    for (let i = 0; i < checks; i++) { await t.check(); later(15); }
    expect(t.mails).toHaveLength(3);
  });

  it.each([
    ["refuses the key", () => error(401, "api_key_expired", "Expired")],
    ["is down", down],
  ])("a problem that comes back within a day (Stripe %s) and stays is mailed again after the day", async (_, fail) => {
    stopClock();
    const t = setup();
    await t.create();
    const checks = async (hours: number) => { for (let i = 0; i < hours * 4; i++) { await t.check(); later(15); } };
    t.stripe.fail = fail;
    await checks(3);
    t.stripe.fail = null;
    await checks(1);
    t.stripe.fail = fail;
    await checks(19);
    expect(t.mails).toHaveLength(1);
    await checks(48);
    expect(t.mails).toHaveLength(2);
  });

  it("checks that are all cut off still get to every link, and tell what is wrong", async () => {
    const t = setup([1, 2, 3].map((n) => invoiceRow({ id: `inv-${n}`, number: `2026-00${n}` })));
    for (const n of [1, 2, 3]) await t.create(`inv-${n}`);
    const [first, second, third] = [...t.stripe.links].sort((a, b) => (a.id < b.id ? -1 : 1));
    t.stripe.pay(t.stripe.open(third));
    t.ctx.store.claim = async () => true; // the lock of a killed check has run out
    const { set, delete: remove } = t.ctx.store;
    t.stripe.fail = (_call, params) => {
      if (params.payment_link === first.id) return error(400, "parameter_invalid", "Oops");
      // The server is stopped at the second link, whenever it gets there
      if (params.payment_link === second.id) t.ctx.store.set = t.ctx.store.delete = () => new Promise(() => {});
    };
    for (let i = 0; i < 3; i++) {
      await Promise.race([t.check(), new Promise((resolve) => setTimeout(resolve, 50))]);
      Object.assign(t.ctx.store, { set, delete: remove });
    }
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toMatchObject([{ text: expect.stringContaining("Stripe answered 400") }]);
  });

  it("the alert is not lost when the server stops before it is stored", async () => {
    const t = await paidLink();
    t.stripe.fail = () => error(401, "api_key_expired", "Expired");
    const set = t.ctx.store.set;
    t.ctx.store.set = async (key, value) => { if (key.startsWith("alert:")) throw new Error("connection lost"); return set(key, value); };
    await t.check().catch(() => {});
    t.ctx.store.set = set;
    await t.check();
    expect(t.mails).toHaveLength(1);
  });

  it("without a usable key nothing is asked of Stripe, and admins are told once", async () => {
    const t = setup(undefined, { key: null });
    await t.check();
    await t.check();
    expect(t.stripe.requests).toEqual([]);
    expect(t.mails).toEqual([{ roles: ["admin"], subject: "Card payments are not being checked", text: expect.stringContaining("no usable key: it is missing or cannot be decrypted") }]);
  });

  it("without a key and switched off, only a link that can still be paid is a problem", async () => {
    const off = setup(undefined, { key: null, enabled: false });
    await off.check();
    expect(off.mails).toEqual([]);
    const t = setup();
    await t.create();
    t.ctx.settings.enabled = false;
    delete t.ctx.secrets.apiKey;
    await t.check();
    expect(t.mails).toHaveLength(1);
  });

  it.each(["refund", "dispute"] as const)("a payment of the old account does not stop the search for every %s", async (kind) => {
    const t = await paidLink(twoInvoices());
    const lookup = kind === "refund" ? "GET /refunds" : "GET /disputes";
    t.stripe.fail = (call, params) => (call === lookup && params.payment_intent ? down() : undefined);
    await t.check();
    const other = t.useKey(testKey(), new FakeStripe(""));
    await t.create("inv-2");
    const session = other.pay();
    await t.check();
    await t.check();
    t.mails.length = 0;
    other[kind](session);
    other.requests.length = 0;
    await t.check();
    expect(t.mails).toMatchObject([{ subject: expect.stringContaining("2026-002") }]);
    expect(other.calls(lookup)).toHaveLength(1); // the old payment is not looked for any more
  });

  it("a payment whose refunds cannot be read does not stop the search, and is looked at again", async () => {
    const t = await paidLink();
    t.stripe.fail = (call, params) => (call === "GET /refunds" && params.payment_intent ? error(400, "parameter_invalid", "Oops") : undefined);
    await t.check();
    expect(t.mails).toMatchObject([{ text: expect.stringContaining("Refunds: Stripe answered 400") }]);
    t.stripe.refund(t.session);
    await t.check();
    expect(t.mails.slice(1)).toMatchObject([{ subject: "Refund for invoice 2026-001" }]);
    t.stripe.fail = null;
    t.stripe.requests.length = 0;
    await t.check();
    await t.check();
    expect(t.stripe.calls("GET /refunds").filter((r) => r.params.payment_intent)).toHaveLength(1);
  });

  it("a dispute opened while the key of another account was in use is told when the old key is back", async () => {
    stopClock();
    const t = await paidLink();
    await t.check();
    await t.check(); // the link is done and forgotten
    const old = t.key!;
    t.useKey(testKey(), new FakeStripe(""));
    t.stripe.dispute(t.session);
    for (let i = 0; i < 3; i++) { later(24 * 60); await t.check(); }
    t.useKey(old);
    await t.check();
    expect(t.mails).toMatchObject([{ subject: "Disputed payment for invoice 2026-001" }]);
    expect(t.mails).toHaveLength(1);
  });

  it("a refund made while the old key did not work is told under a new key", async () => {
    stopClock();
    const t = await paidLink();
    await t.check();
    t.stripe.refund(t.session);
    later(3 * 24 * 60);
    t.useKey(testKey());
    await t.check();
    expect(t.mails).toMatchObject([{ subject: "Refund for invoice 2026-001" }]);
  });

  it("a link that always fails does not stop the search for refunds", async () => {
    stopClock();
    const t = setup(twoInvoices());
    await t.create();
    await t.create("inv-2");
    t.stripe.pay();
    t.stripe.fail = (_call, params) => (params.payment_link === t.stripe.links[0].id ? error(400, "parameter_invalid", "Oops") : undefined);
    await t.check();
    later(3 * 24 * 60);
    await t.check();
    await t.check();
    const from = Number(t.stripe.calls("GET /refunds").at(-1)!.params["created[gte]"]);
    expect(Date.now() / 1000 - from).toBeLessThan(2 * 3600);
  });
});

describe("a link the key cannot reach", () => {
  const start = async () => {
    const t = setup(twoInvoices());
    await t.create();
    await t.create("inv-2");
    return t;
  };

  it.each(["error", "empty"] as const)("of another account (Stripe lists its visits as: %s) is told once, with all invoices", async (foreignList) => {
    const t = await start();
    const other = t.useKey(testKey(), new FakeStripe(""));
    other.foreignList = foreignList;
    for (let i = 0; i < 3; i++) await t.check();
    expect(t.mails).toEqual([{ roles: ["admin"], subject: "Payment links that NextCRM no longer watches", text: expect.stringContaining("2026-001 (test), 2026-002 (test)") }]);
    expect(t.stripe.links.map((l) => l.active)).toEqual([true, true]);
  });

  it.each([["test", "live"], ["live", "test"]] as const)("of %s mode is told once after the change to %s mode, without asking Stripe", async (before, after) => {
    const t = setup(undefined, { key: testKey(before) });
    await t.create();
    const other = t.useKey(testKey(after), new FakeStripe(""));
    await t.check();
    await t.check();
    expect(t.mails).toMatchObject([{ text: expect.stringContaining(`2026-001 (${before})`) }]);
    expect(other.calls("GET /payment_links")).toEqual([]);
  });

  it("is not told again after one more change of account, and an invoice is named once", async () => {
    const t = await start();
    t.invoice.balanceDue = "1000.00";
    await t.create(); // the first link is off, but not forgotten yet
    t.useKey(testKey(), new FakeStripe(""));
    await t.check();
    t.useKey(testKey(), new FakeStripe(""));
    await t.check();
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0].text).toContain(": 2026-001 (test), 2026-002 (test).");
  });

  it("does not switch off the new link of its invoice", async () => {
    const t = setup();
    await t.create();
    const other = t.useKey(testKey(), new FakeStripe(""));
    await t.create();
    await t.check();
    await t.check();
    expect(other.links).toMatchObject([{ active: true }]);
  });

  it("is looked up again at every check, and a link that is reached is not", async () => {
    const t = await start();
    const [wrong, right] = t.stripe.links;
    t.useKey(testKey());
    t.stripe.fail = (call) => (call === `GET /payment_links/${wrong.id}` ? error(404, "resource_missing", "No such payment link") : undefined);
    await t.check();
    t.stripe.fail = null;
    t.stripe.pay(t.stripe.open(wrong));
    await t.check();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.stripe.calls(`GET /payment_links/${wrong.id}`)).toHaveLength(2);
    expect(t.stripe.calls(`GET /payment_links/${right.id}`)).toHaveLength(1);
  });

  it.each(["the same key", "a new key"])("comes back under %s when the invoice has another one: one stays on, and a payment with either is found", async (which) => {
    for (const paidOne of [0, 1]) {
      const t = setup();
      await t.create();
      t.useKey(testKey());
      t.stripe.fail = (call) => (call.startsWith("GET /payment_links") ? error(404, "resource_missing", "No such payment link") : undefined);
      await t.create();
      expect(t.stripe.links.map((l) => l.active)).toEqual([true, true]);
      const page = t.stripe.open(t.stripe.links[paidOne]);
      t.stripe.fail = null;
      if (which === "a new key") t.useKey(testKey());
      await t.check();
      await t.check();
      expect(t.stripe.links.filter((l) => l.active)).toHaveLength(1);
      expect((await t.ctx.store.list("link:")).filter((e) => (e.value as { active: boolean }).active)).toHaveLength(1);
      t.stripe.pay(page);
      await t.check();
      expect(t.recordPayment).toHaveBeenCalledTimes(1);
    }
  });

  it("comes back for an old amount: the link for the new amount stays on", async () => {
    // Stripe's ids are random, and the check goes by id: both orders are met
    for (let i = 0; i < 12; i++) {
      const t = setup();
      await t.create();
      t.invoice.balanceDue = "1000.00";
      t.useKey(testKey());
      t.stripe.fail = (call) => (call.startsWith("GET /payment_links") ? error(404, "resource_missing", "No such payment link") : undefined);
      await t.create();
      // The old one cannot be switched off at first
      t.stripe.fail = (call) => (call === `POST /payment_links/${t.stripe.links[0].id}` ? down() : undefined);
      await t.check();
      await t.check();
      t.stripe.fail = null;
      await t.check();
      expect(t.stripe.links.map((l) => [l.amount, l.active])).toEqual([[121000, false], [100000, true]]);
    }
  });

  it("is watched again when the old key comes back", async () => {
    const t = await start();
    const old = t.key!;
    t.useKey(testKey(), new FakeStripe(""));
    await t.check();
    t.stripe.pay(t.stripe.open(t.stripe.links[0]));
    t.useKey(old);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toHaveLength(1);
  });

  it("is not a link of the same account under a new key", async () => {
    const t = await start();
    t.useKey(testKey());
    t.stripe.pay();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toEqual([]);
  });

  it.each([
    ["an outage", down],
    ["a missing permission", () => error(403, "", "Having 'payment_links_read' would allow this request")],
    ["a wrong key", () => error(401, "api_key_invalid", "Invalid")],
    ["another 404", () => error(404, "", "Not found")],
  ])("is not confused with %s", async (_, fail) => {
    const t = await start();
    t.useKey(testKey());
    t.stripe.fail = fail;
    await t.check();
    expect(JSON.stringify(t.mails)).not.toContain("no longer watches");
    t.stripe.fail = null;
    t.stripe.pay();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
  });
});
