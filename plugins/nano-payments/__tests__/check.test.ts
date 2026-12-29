import { storedQuotes } from "../quotes";
import { UNIT } from "../nano";
import { hash } from "./fake-node";
import { ACCOUNT, invoiceRow, setup } from "./helpers";

const MIN = 60_000;

/** Quotes the invoice, and returns what the customer must send. */
async function quoted(t: ReturnType<typeof setup>, invoiceId = "inv-1") {
  await t.create(invoiceId);
  const quotes = await storedQuotes(t.ctx, invoiceId);
  return BigInt(quotes[quotes.length - 1].raw);
}

beforeEach(() => jest.useFakeTimers({ now: new Date("2026-12-29T10:00:00Z"), doNotFake: ["nextTick", "setImmediate"] }));
afterEach(() => jest.useRealTimers());

describe("quoting an invoice", () => {
  it("asks for what is owed at the present price, plus a millionth that tells it apart", async () => {
    const t = setup();
    expect(await t.create()).toBe("Quoted at 1512.500001 XNO");
    const [q] = await storedQuotes(t.ctx);
    expect(q).toMatchObject({ invoiceId: "inv-1", number: "2026-001", amount: "1210.00", currency: "EUR", price: "0.8", account: ACCOUNT, paidBy: null });
    expect(BigInt(q.raw)).toBe(BigInt(1512500001) * UNIT);
    expect(q.expiresAt - q.createdAt).toBe(60 * MIN);
    expect(await t.create()).toBe("This invoice already has a quote in XNO");
  });

  it("never asks two open quotes for the same amount", async () => {
    const t = setup([invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })]);
    const a = await quoted(t, "inv-1");
    const b = await quoted(t, "inv-2");
    expect(b).toBe(a + UNIT);
  });

  it("quotes again when the amount owed changed or the quote ran out", async () => {
    const t = setup();
    await t.create();
    t.invoice.balanceDue = "1000.00";
    expect(await t.create()).toBe("Quoted at 1250.000001 XNO");
    jest.advanceTimersByTime(61 * MIN);
    expect(await t.create()).toMatch(/^Quoted at 1250\.00000\d XNO$/);
    expect(await storedQuotes(t.ctx)).toHaveLength(3);
  });

  it("refuses when it cannot quote", async () => {
    await expect(setup(undefined, { enabled: false }).create()).rejects.toThrow("Payments in Nano are switched off.");
    await expect(setup(undefined, { account: "" }).create()).rejects.toThrow("An administrator has to enter");
    await expect(setup(undefined, { nodeUrl: null }).create()).rejects.toThrow("An administrator has to enter");
    await expect(setup([invoiceRow({ balanceDue: "0.00" })]).create()).rejects.toThrow("Nothing is owed");
    await expect(setup([invoiceRow({ currency: "XYZ" })]).create()).rejects.toThrow("There is no price of XNO in XYZ");
    const down = setup();
    down.node.down = true;
    await expect(down.create()).rejects.toThrow("The price of XNO could not be read.");
    expect(await storedQuotes(down.ctx)).toHaveLength(0);
  });
});

describe("the check", () => {
  it("does not ask the node while nothing can be paid", async () => {
    const t = setup();
    await t.check();
    expect(t.node.calls).toEqual([]);
  });

  it("records a payment that is not yet received, once, as the amount owed", async () => {
    const t = setup();
    const raw = await quoted(t);
    jest.advanceTimersByTime(3 * MIN);
    t.node.send(hash(1), raw, ACCOUNT);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.recordPayment).toHaveBeenCalledWith({
      invoiceId: "inv-1", externalId: hash(1), amount: "1210.00", currency: "EUR", paidAt: new Date("2026-12-29T10:03:00Z"), method: "Nano (XNO)",
    });
    expect(t.invoice.status).toBe("PAID");
    t.node.pocket(hash(1));
    await t.check();
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails).toEqual([]);
  });

  it("finds a payment the wallet received before the check, and one seen in both lists only once", async () => {
    const t = setup([invoiceRow(), invoiceRow({ id: "inv-2", number: "2026-002" })]);
    const a = await quoted(t, "inv-1");
    const b = await quoted(t, "inv-2");
    t.node.send(hash(1), a, ACCOUNT, { received: true });
    t.node.send(hash(2), b, ACCOUNT);
    t.node.received.add(hash(2));
    await t.check();
    expect(t.recordPayment.mock.calls.map(([p]) => [p.invoiceId, p.externalId]).sort()).toEqual([["inv-1", hash(1)], ["inv-2", hash(2)]]);
  });

  it("waits for confirmation", async () => {
    const t = setup();
    const raw = await quoted(t);
    t.node.send(hash(1), raw, ACCOUNT, { confirmed: false });
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    t.node.blocks.get(hash(1))!.confirmed = true;
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
  });

  it("ignores other amounts, other sends and payments older than the quote", async () => {
    const t = setup();
    const raw = await quoted(t);
    t.node.send(hash(1), raw + UNIT, ACCOUNT);
    t.node.send(hash(2), raw - UNIT, ACCOUNT);
    t.node.send(hash(3), raw, ACCOUNT, { at: Date.now() - 60 * MIN });
    t.node.send(hash(4), raw, ACCOUNT, { subtype: "receive" });
    await t.check();
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    expect(t.mails).toEqual([]);
    expect(t.node.calls.filter((c) => c === "block_info")).toHaveLength(2);
  });

  it("records the quoted amount when the amount owed changed after the quote", async () => {
    const t = setup();
    const raw = await quoted(t);
    t.invoice.paidTotal = "210.00";
    t.invoice.balanceDue = "1000.00";
    t.node.send(hash(1), raw, ACCOUNT);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledWith(expect.objectContaining({ amount: "1210.00" }));
    expect(t.mails).toEqual([expect.objectContaining({ roles: ["admin"], subject: "Invoice 2026-001 is overpaid" })]);
    expect(t.mails[0].text).toContain("overpaid by 210.00 EUR");
    expect(t.mails[0].text).toContain(hash(1));
  });

  it("does not record a payment made after the quote ran out, and tells admins", async () => {
    const t = setup();
    const raw = await quoted(t);
    jest.advanceTimersByTime(70 * MIN);
    t.node.send(hash(1), raw, ACCOUNT);
    await t.check();
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0].subject).toBe("Late payment for invoice 2026-001");
    expect(t.mails[0].text).toContain("1512.500001 XNO");
    expect(t.mails[0].text).toContain("2026-12-29 11:00 UTC");
  });

  it("records a payment made in time but found late, after the node was down", async () => {
    const t = setup();
    const raw = await quoted(t);
    t.node.down = true;
    t.node.send(hash(1), raw, ACCOUNT, { at: Date.now() + 30 * MIN });
    jest.advanceTimersByTime(30 * MIN);
    await t.check();
    expect(t.recordPayment).not.toHaveBeenCalled();
    jest.advanceTimersByTime(3 * 60 * MIN);
    await t.check();
    expect(t.mails.map((m) => m.subject)).toEqual(["Nano payments are not being checked"]);
    expect(t.mails[0].text).toContain("since 2026-12-29 10:30 UTC");
    expect(t.mails[0].text).not.toContain("node.example.com");
    await t.check();
    expect(t.mails).toHaveLength(1);
    t.node.down = false;
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledWith(expect.objectContaining({ externalId: hash(1), paidAt: new Date("2026-12-29T10:30:00Z") }));
  });

  it("does not record a second payment of the same quote", async () => {
    const t = setup();
    const raw = await quoted(t);
    t.node.send(hash(1), raw, ACCOUNT);
    t.node.send(hash(2), raw, ACCOUNT);
    await t.check();
    expect(t.recordPayment).toHaveBeenCalledTimes(1);
    expect(t.mails.map((m) => m.subject)).toEqual(["Payment for invoice 2026-001 was not recorded"]);
    expect(t.mails[0].text).toContain("a second payment of the same amount");
  });

  it("tells admins when the invoice takes no payment any more", async () => {
    const t = setup();
    const raw = await quoted(t);
    t.invoice.status = "CANCELLED";
    t.node.send(hash(1), raw, ACCOUNT);
    await t.check();
    expect(t.mails.map((m) => m.subject)).toEqual(["Payment for invoice 2026-001 was not recorded"]);
    await t.check();
    expect(t.mails).toHaveLength(1);
  });

  it("forgets a quote a week after it ran out", async () => {
    const t = setup();
    await quoted(t);
    jest.advanceTimersByTime(60 * MIN + 7 * 24 * 60 * MIN - MIN);
    await t.check();
    expect(await storedQuotes(t.ctx)).toHaveLength(1);
    jest.advanceTimersByTime(2 * MIN);
    await t.check();
    expect(await storedQuotes(t.ctx)).toHaveLength(0);
  });
});
