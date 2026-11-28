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

describe("order send honours a manager's reject", () => {
  it("the order goes out, but the customer OXO ERP matched is not linked to an account that rejected it", async () => {
    const t = await setup();
    await t.ctx.store.set(K.rejected(900, "a1"), { at: now.toISOString() });
    expect(await sendOrder(t.ctx, t.client, "o1", now)).toBe("sent");
    expect(await t.ctx.store.get(K.account("a1"))).toBeNull();
    expect(await t.ctx.store.get(K.customer(900))).toBeNull();
    expect(t.ctx.logs).toEqual(expect.arrayContaining([expect.objectContaining({ level: "warn" })]));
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
