import type { PageProps } from "@nextcrm/plugin-sdk";
import { createTranslator } from "next-intl";
import plugin from "../plugin";
import en from "../messages/en.json";
import { LinkProposalsPage } from "../ui/LinkProposalsPage";
import { confirmAllProposals, rejectProposal } from "../proposals";
import { K, type Proposal } from "../store";
import { customer } from "./fake-oxo";
import { mk, now } from "./helpers";

const acc = (id: string, over: Record<string, unknown> = {}) => ({ id, name: `Acc ${id}`, company_id: null, vat: null, billing_postal_code: null, assigned_to: "u-rep", deletedAt: null as Date | null, ...over });
const proposal = (id: number, accountId: string): Proposal => ({ customerId: id, name: `Co ${id}`, accountId, reason: "number", foundAt: now.toISOString(), customer: customer(id) });

/** Two open proposals: customer 1 → a1, customer 2 → a2. */
async function twoProposals(extra: ReturnType<typeof acc>[] = []) {
  const r = mk({}, { accounts: [acc("a1"), acc("a2"), ...extra] });
  await r.ctx.store.set(K.proposal(1), proposal(1, "a1"));
  await r.ctx.store.set(K.proposal(2), proposal(2, "a2"));
  return r;
}
const open = async (ctx: { store: { list: (p: string) => Promise<{ value: unknown }[]> } }) => (await ctx.store.list("proposal:")).map((e) => e.value as Proposal).filter((p) => !p.decided);

describe("a manager confirms every open link proposal at once", () => {
  it("confirms each open proposal the way a single confirm does", async () => {
    const { ctx } = await twoProposals();
    expect(await confirmAllProposals(ctx, now)).toEqual({ confirmed: 2, skipped: 0 });
    expect(await open(ctx)).toEqual([]);
    expect(await ctx.store.get(K.proposal(1))).toMatchObject({ decided: "confirmed" });
    expect(await ctx.store.get(K.confirmed(1, "a1"))).toEqual({ at: now.toISOString() });
    expect(await ctx.store.get(K.confirmed(2, "a2"))).toEqual({ at: now.toISOString() });
    expect(await ctx.store.get(K.job)).toBeTruthy();
  });

  it("skips a pair linked meanwhile and a pair whose account was deleted, and counts them", async () => {
    const { ctx } = await twoProposals([acc("a3", { deletedAt: now })]);
    await ctx.store.set(K.proposal(3), proposal(3, "a3"));
    await ctx.store.set(K.customer(1), { accountId: "a1" });
    expect(await confirmAllProposals(ctx, now)).toEqual({ confirmed: 1, skipped: 2 });
    expect(await ctx.store.get(K.confirmed(1, "a1"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(3, "a3"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(2, "a2"))).toBeTruthy();
    expect((await open(ctx)).map((p) => p.customerId)).toEqual([1, 3]);
  });

  it("leaves an already decided proposal as it was", async () => {
    const { ctx } = await twoProposals();
    await rejectProposal(ctx, { customerId: "1", accountId: "a1" }, now);
    const later = new Date(now.getTime() + 60_000);
    expect(await confirmAllProposals(ctx, later)).toEqual({ confirmed: 1, skipped: 0 });
    expect(await ctx.store.get(K.proposal(1))).toMatchObject({ decided: "rejected" });
    expect(await ctx.store.get(K.rejected(1, "a1"))).toEqual({ at: now.toISOString() });
    expect(await ctx.store.get(K.confirmed(1, "a1"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(2, "a2"))).toEqual({ at: later.toISOString() });
  });

  it("a store failure mid-batch fails the whole action and is not counted as skipped", async () => {
    const { ctx } = await twoProposals();
    const set = ctx.store.set.bind(ctx.store);
    let writes = 0;
    ctx.store.set = async (key, value) => {
      if (key.startsWith("confirmed:") && ++writes === 2) throw new Error("store unavailable");
      return set(key, value);
    };
    await expect(confirmAllProposals(ctx, now)).rejects.toThrow("store unavailable");
  });
});

describe("the Confirm all button and its page action", () => {
  const confirmAll = plugin.extensions.pageActions.find((a) => a.id === "confirmAll")!;

  it("the page action confirms all and tells the manager the counts", async () => {
    const { ctx } = await twoProposals();
    const t = createTranslator({ locale: "en", messages: en, onError: (e) => { throw e; } });
    ctx.t = ((key: string, params?: Record<string, unknown>) => t(key as never, params as never)) as never;
    expect(await confirmAll.handler(ctx, {})).toBe("Confirmed: 2. Skipped: 0. The next sync links the accounts.");
    expect(await open(ctx)).toEqual([]);
  });

  it("is a manager action, exactly like a single confirm", () => {
    expect(confirmAll.roles).toEqual(plugin.extensions.pageActions.find((a) => a.id === "confirm")!.roles);
    expect(confirmAll.roles).toEqual(["manager", "admin"]);
  });

  it("the page shows Confirm all only while proposals are open", async () => {
    // The page compiles to the classic JSX runtime in jest.
    (global as any).React = jest.requireActual("react");
    const { ctx } = await twoProposals();
    const actionButton = jest.fn(() => null);
    const render = () => LinkProposalsPage({ ctx, actionButton } as unknown as PageProps<any, any>);
    await render();
    expect(actionButton).toHaveBeenCalledWith({ action: "confirmAll", input: {}, label: "proposals.confirmAll" });
    await confirmAllProposals(ctx, now);
    actionButton.mockClear();
    await render();
    expect(actionButton).not.toHaveBeenCalled();
  });
});
