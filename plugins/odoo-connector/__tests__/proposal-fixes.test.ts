import { findOrCreateCustomer } from "../odoo-partners";
import { confirmProposal, rejectProposal } from "../proposals";
import { K, type Proposal } from "../store";
import { account, mkOrders } from "./orders-helpers";
import { company, mk, now } from "./helpers";
import { runSync } from "../sync";

const odooCustomer = (over = {}) => ({ id: 50, name: "Bubble s.r.o.", parent_id: false, active: true, type: "contact", company_registry: "12345678", vat: false, country_id: [56, "CZ"], street: "Main 1", city: "Praha", zip: "11000", property_product_pricelist: [234, "Retail (CZK)"], ...over });

describe("order send honours a manager's reject", () => {
  it("a rejected pair is no match: the account gets a new Odoo customer, the rejected one stays unlinked", async () => {
    const { ctx, client, sales } = mkOrders({ sales: { partners: [odooCustomer()] } });
    await ctx.store.set(K.rejected(50, "a1"), { at: now.toISOString() });
    const r = await findOrCreateCustomer(ctx, client, account(), 9, now);
    expect(r.created).toBe(true);
    expect(r.partnerId).not.toBe(50);
    expect(await ctx.store.get(K.account("a1"))).toMatchObject({ partnerId: r.partnerId });
    expect(await ctx.store.get(K.partner(50))).toBeNull();
    expect(sales.partners).toHaveLength(2);
  });
});

describe("order send honours a manager's reject (several matches)", () => {
  it("a rejected first match does not hide a second partner with the same number", async () => {
    const { ctx, client, sales } = mkOrders({ sales: { partners: [odooCustomer(), odooCustomer({ id: 51 })] } });
    await ctx.store.set(K.rejected(50, "a1"), { at: now.toISOString() });
    expect(await findOrCreateCustomer(ctx, client, account(), 9, now)).toEqual({ partnerId: 51, created: false });
    expect(sales.partners).toHaveLength(2);
  });
});

describe("a proposal closes once its customer is linked by any path", () => {
  const proposal: Proposal = { partnerId: 50, name: "Bubble s.r.o.", accountId: "a1", reason: "number", foundAt: now.toISOString() };
  const pair = { partnerId: "50", accountId: "a1" };

  it("order send links the proposed pair and closes the proposal; confirm and reject then refuse", async () => {
    const { ctx, client } = mkOrders({ sales: { partners: [odooCustomer()] } });
    await ctx.store.set(K.proposal(50), proposal);
    expect(await findOrCreateCustomer(ctx, client, account(), 9, now)).toEqual({ partnerId: 50, created: false });
    expect(await ctx.store.get(K.proposal(50))).toBeNull();
    await expect(rejectProposal(ctx, pair, now)).rejects.toThrow("proposals.gone");
    await expect(confirmProposal(ctx, pair, now)).rejects.toThrow("proposals.gone");
    expect(await ctx.store.get(K.rejected(50, "a1"))).toBeNull();
  });

  it.each([["confirm", confirmProposal], ["reject", rejectProposal]])("%s refuses an open proposal whose customer is already linked, and writes nothing", async (_, act) => {
    const { ctx } = mkOrders();
    await ctx.store.set(K.proposal(50), proposal);
    await ctx.store.set(K.partner(50), { accountId: "a1" });
    await expect(act(ctx, pair, now)).rejects.toThrow("proposals.linked");
    expect(await ctx.store.get(K.rejected(50, "a1"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(50, "a1"))).toBeNull();
    expect(await ctx.store.get(K.job("sync"))).toBeNull();
  });

  it.each([["confirm", confirmProposal], ["reject", rejectProposal]])("%s refuses a proposal whose account was deleted", async (_, act) => {
    const { ctx } = mkOrders({ accounts: [account({ deletedAt: now })] });
    await ctx.store.set(K.proposal(50), proposal);
    await expect(act(ctx, pair, now)).rejects.toThrow("proposals.gone");
    expect(await ctx.store.get(K.job("sync"))).toBeNull();
  });

  it("the next sync clears a proposal whose account was deleted; the customer gets its own account", async () => {
    const accounts = [{ id: "a1", name: "Old name", company_id: "27082440", billing_country: "CZ", deletedAt: null as Date | null }];
    const { ctx, client } = mk([company(1, { company_registry: "27082440" })], accounts);
    await runSync(ctx, client, now);
    expect(await ctx.store.get(K.proposal(1))).toMatchObject({ accountId: "a1" });
    accounts[0].deletedAt = now;
    await runSync(ctx, client, new Date(now.getTime() + 60_000));
    expect(await ctx.store.get(K.proposal(1))).toBeNull();
    expect(await ctx.store.get(K.partner(1))).toEqual({ accountId: accounts[1].id });
  });
});

describe("a confirmed pair is linked even when Odoo archived the customer", () => {
  it("the next sync links the archived customer to the confirmed account, marked archived, fields untouched", async () => {
    const partners = [company(1, { company_registry: "27082440" })];
    const accounts = [{ id: "a1", name: "Old name", company_id: "27082440", vat: null, billing_country: "CZ", deletedAt: null, assigned_to: "someone" }];
    const { ctx, client } = mk(partners, accounts);
    await runSync(ctx, client, now);
    partners[0].active = false;
    await confirmProposal(ctx, { partnerId: "1", accountId: "a1" }, now);
    await runSync(ctx, client, new Date(now.getTime() + 60_000));
    expect(await ctx.store.get(K.partner(1))).toEqual({ accountId: "a1" });
    expect(await ctx.store.get(K.account("a1"))).toMatchObject({ partnerId: 1, archived: true });
    expect(accounts).toHaveLength(1);
    expect(accounts[0].name).toBe("Old name");
  });

  it("an archived customer is not linked to a confirmed account another customer took meanwhile", async () => {
    const partners = [company(1, { company_registry: "27082440", active: false })];
    const { ctx, client } = mk(partners, [{ id: "a1", name: "Old name", company_id: "27082440", billing_country: "CZ", deletedAt: null }]);
    await ctx.store.set(K.cursor, { at: "2026-10-10 08:00:00" });
    await ctx.store.set(K.confirmed(1, "a1"), { at: now.toISOString() });
    await ctx.store.set(K.account("a1"), { partnerId: 2, syncedAt: now.toISOString(), salesperson: null });
    await runSync(ctx, client, new Date(now.getTime() + 60_000));
    expect(await ctx.store.get(K.partner(1))).toBeNull();
    expect(await ctx.store.get(K.account("a1"))).toMatchObject({ partnerId: 2 });
  });

  it("a confirmed key is removed once the pair is linked, or once its account is deleted", async () => {
    const accounts = [
      { id: "a1", name: "Old name", company_id: "27082440", billing_country: "CZ", deletedAt: null as Date | null },
      { id: "a2", name: "Gone", company_id: "27082441", billing_country: "CZ", deletedAt: now as Date | null },
    ];
    const { ctx, client } = mk([company(1, { company_registry: "27082440" }), company(2, { company_registry: "27082441", active: false })], accounts);
    await runSync(ctx, client, now);
    await confirmProposal(ctx, { partnerId: "1", accountId: "a1" }, now);
    await ctx.store.set(K.confirmed(2, "a2"), { at: now.toISOString() });
    await runSync(ctx, client, new Date(now.getTime() + 60_000));
    await runSync(ctx, client, new Date(now.getTime() + 120_000));
    expect(await ctx.store.get(K.partner(1))).toEqual({ accountId: "a1" });
    expect(await ctx.store.get(K.confirmed(1, "a1"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(2, "a2"))).toBeNull();
    expect(await ctx.store.get(K.partner(2))).toBeNull();
  });
});
