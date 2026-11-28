import { emptyRows, syncCustomers, zeroCustomers, type CustomerRun } from "../customers";
import { sendOrder } from "../orders-out";
import { confirmProposal, rejectProposal } from "../proposals";
import { K, type Proposal } from "../store";
import { customer, order as oxoOrder } from "./fake-oxo";
import { mk, now } from "./helpers";

const answer = () => oxoOrder(501, { number: "PRO0501", crmNumber: "ORD-2026-0001", customerId: 900, deliveryAddressId: null, priceListId: null, lines: [{ id: 1, productId: 11, quantity: "6", deliveredQty: "0", unitPrice: "757.76", discount: "0", listPrice: "900", belowList: false }] });

async function setup(accountOver = {}) {
  const t = mk({ post: () => ({ status: 201, body: answer() }) }, {
    accounts: [{ id: "a1", name: "Puffbox s.r.o.", company_id: "19737955", vat: "CZ19737955", billing_country: "CZ", deletedAt: null, ...accountOver }],
    users: [{ id: "u1", name: "Jana Obchodní" }],
    orders: [{ id: "o1", number: "ORD-2026-0001", status: "READY", source: "CRM", externalRef: null, accountId: "a1", ownerId: "u1", currency: "CZK", lines: [{ productId: "p537", sku: "533002", quantity: "6", unitPrice: "757.76" }] }],
  }, { sendOrders: true });
  await t.ctx.store.set(K.product("p537"), { oxoId: 11, ref: "537", templateId: null, categoryRef: null });
  return t;
}
const proposal: Proposal = { customerId: 900, name: "Puffbox s.r.o.", accountId: "a1", reason: "number", foundAt: now.toISOString(), customer: customer(900) };
const pair = { customerId: "900", accountId: "a1" };

describe("order send holds an order that OXO ERP would put on a rejected customer", () => {
  const rejected = async (t: Awaited<ReturnType<typeof setup>>, id = 900) => t.ctx.store.set(K.rejected(id, "a1"), { at: now.toISOString() });
  const posted = (t: Awaited<ReturnType<typeof setup>>) => t.oxo.calls.filter((c) => c.method === "POST");

  it.each([
    ["IČO", customer(900, { ico: "19737955" })],
    ["name + zip", customer(900, { name: " puffbox S.R.O. ", zip: "11000" })],
  ])("a match by %s on a rejected customer fails the order before anything is created in OXO ERP", async (_, c) => {
    const t = await setup({ billing_postal_code: "11000" });
    t.oxo.customers = [c];
    await rejected(t);
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("failed");
    expect(posted(t)).toEqual([]);
    expect(t.data.orders[0].status).toBe("SYNC_FAILED");
    expect((await t.ctx.store.get<{ reason: string }>(K.failed("o1")))?.reason).toBe("orders.rejectedCustomer");
    expect(await t.ctx.store.get(K.account("a1"))).toBeNull();
  });

  it("OXO ERP's own rule decides: the lowest-id active match wins, so an older customer that is not rejected takes the order", async () => {
    const t = await setup();
    // listed by updatedAt, so the rejected 900 comes first
    t.oxo.customers = [customer(900, { ico: "19737955", updatedAt: "2026-10-01T08:00:00.000Z" }), customer(800, { ico: "19737955" }), customer(700, { ico: "19737955", active: false })];
    await rejected(t);
    t.oxo.post = () => ({ status: 201, body: { ...answer(), customerId: 800 } });
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("sent");
    expect(await t.ctx.store.get(K.customer(800))).toEqual({ accountId: "a1" });
  });

  it("an IČO match wins over name + zip, as in OXO ERP", async () => {
    const t = await setup({ billing_postal_code: "11000" });
    t.oxo.customers = [customer(900, { name: "Puffbox s.r.o.", zip: "11000" }), customer(950, { ico: "19737955" })];
    await rejected(t);
    t.oxo.post = () => ({ status: 201, body: { ...answer(), customerId: 950 } });
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("sent");
  });

  it("backstop: when OXO ERP still answers with a rejected customer, the order stays sent but the CRM links nothing and tells admins", async () => {
    const t = await setup();
    t.oxo.customers = [customer(800, { ico: "19737955" })];   // the check sees a customer that is not rejected
    await rejected(t);
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("sent");   // answer() puts the order on customer 900
    expect(await t.ctx.store.get(K.account("a1"))).toBeNull();
    expect(await t.ctx.store.get(K.customer(900))).toBeNull();
    expect(t.ctx.logs).toEqual(expect.arrayContaining([expect.objectContaining({ level: "warn" })]));
    expect(t.ctx.notifications).toEqual([expect.objectContaining({ roles: ["admin"], subject: "mail.rejectedLinkSubject" })]);
  });

  it("an account without a rejected pair, or a linked account, is sent without reading the customer list", async () => {
    const t = await setup();
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("sent");
    const linked = await setup();
    await rejected(linked);
    await linked.ctx.store.set(K.account("a1"), { customerId: 222, syncedAt: "x", priceListId: null, addresses: [] });
    expect(await sendOrder(linked.ctx, linked.client, "o1", now)).toBe("sent");
    expect([...t.oxo.calls, ...linked.oxo.calls].filter((c) => c.path === "/customers")).toEqual([]);
  });
});

describe("a proposal closes once its customer is linked by any path", () => {
  it("order send links the proposed pair and closes the proposal; confirm and reject then refuse", async () => {
    const t = await setup();
    await t.ctx.store.set(K.proposal(900), proposal);
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("sent");
    expect(await t.ctx.store.get(K.customer(900))).toEqual({ accountId: "a1" });
    expect(await t.ctx.store.get(K.proposal(900))).toBeNull();
    await expect(rejectProposal(t.ctx, pair, now)).rejects.toThrow("proposals.gone");
    await expect(confirmProposal(t.ctx, pair, now)).rejects.toThrow("proposals.gone");
    expect(await t.ctx.store.get(K.rejected(900, "a1"))).toBeNull();
  });

  it.each([["confirm", confirmProposal], ["reject", rejectProposal]])("%s refuses an open proposal whose customer is already linked, and writes nothing", async (_, act) => {
    const t = await setup();
    await t.ctx.store.set(K.proposal(900), proposal);
    await t.ctx.store.set(K.customer(900), { accountId: "a1" });
    await expect(act(t.ctx, pair, now)).rejects.toThrow("proposals.linked");
    expect(await t.ctx.store.get(K.rejected(900, "a1"))).toBeNull();
    expect(await t.ctx.store.get(K.confirmed(900, "a1"))).toBeNull();
    expect(await t.ctx.store.get<Proposal>(K.proposal(900))).toEqual(proposal);
  });

  it.each([["confirm", confirmProposal], ["reject", rejectProposal]])("%s refuses a proposal whose account was deleted", async (_, act) => {
    const t = await setup({ deletedAt: now });
    await t.ctx.store.set(K.proposal(900), proposal);
    await expect(act(t.ctx, pair, now)).rejects.toThrow("proposals.gone");
  });

  it("the next sync clears a proposal whose account was deleted; the customer gets its own account", async () => {
    const t = await setup({ deletedAt: now });
    await t.ctx.store.set(K.proposal(900), proposal);
    const r: CustomerRun = { ctx: t.ctx, dry: false, now, counts: zeroCustomers(), rows: emptyRows(), claimed: new Map(), refsDecided: new Set(), proposed: 0 };
    await syncCustomers(r, t.client);
    expect(await t.ctx.store.get(K.proposal(900))).toBeNull();
    expect(await t.ctx.store.get(K.customer(900))).toEqual({ accountId: t.data.accounts[1].id });
  });
});
