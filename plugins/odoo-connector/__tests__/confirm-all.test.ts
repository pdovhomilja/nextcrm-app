import type { PageProps } from "@nextcrm/plugin-sdk";
import { createTranslator } from "next-intl";
import plugin from "../plugin";
import en from "../messages/en.json";
import { LinkProposalsPage } from "../ui/LinkProposalsPage";
import type { RecordData } from "@nextcrm/plugin-sdk";
import { runSync } from "../sync";
import { confirmAllProposals, rejectProposal } from "../proposals";
import { K } from "../store";
import { company, mk, now } from "./helpers";

const acc = (id: string, over: RecordData = {}): RecordData => ({ id, name: `Old ${id}`, company_id: null, vat: null, billing_country: "CZ", deletedAt: null, assigned_to: "someone", ...over });

/** Two open proposals found by a first sync: partner 1 → a1, partner 2 → a2. */
async function twoProposals(extra: RecordData[] = []) {
  const accounts = [acc("a1", { company_id: "27082440" }), acc("a2", { company_id: "27082441" }), ...extra];
  const r = mk([company(1, { company_registry: "27082440" }), company(2, { company_registry: "27082441" })], accounts);
  await runSync(r.ctx, r.client, now);
  expect(await r.ctx.store.list("proposal:")).toHaveLength(2);
  return { ...r, accounts };
}

describe("a manager confirms every open link proposal at once", () => {
  it("confirms each open proposal the way a single confirm does", async () => {
    const { ctx } = await twoProposals();
    expect(await confirmAllProposals(ctx, now)).toEqual({ confirmed: 2, skipped: 0 });
    expect(await ctx.store.list("proposal:")).toEqual([]);
    expect(await ctx.store.get(K.confirmed(1, "a1"))).toEqual({ at: now.toISOString() });
    expect(await ctx.store.get(K.confirmed(2, "a2"))).toEqual({ at: now.toISOString() });
    expect(await ctx.store.get(K.job("sync"))).toBeTruthy();
  });

  it("skips a pair linked meanwhile and a pair whose account was deleted, and counts them", async () => {
    const { ctx, accounts } = await twoProposals([acc("a3", { company_id: "27082442" })]);
    await ctx.store.set(K.proposal(3), { partnerId: 3, name: "Co 3", accountId: "a3", reason: "number", foundAt: now.toISOString() });
    await ctx.store.set(K.partner(1), { accountId: "a1" });
    accounts[2].deletedAt = now;
    expect(await confirmAllProposals(ctx, now)).toEqual({ confirmed: 1, skipped: 2 });
    expect(await ctx.store.get(K.confirmed(1, "a1"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(3, "a3"))).toBeNull();
    expect(await ctx.store.get(K.confirmed(2, "a2"))).toBeTruthy();
    expect((await ctx.store.list("proposal:")).map((e) => e.key)).toEqual([K.proposal(1), K.proposal(3)]);
  });

  it("leaves an already decided proposal as it was", async () => {
    const { ctx } = await twoProposals();
    await rejectProposal(ctx, { partnerId: "1", accountId: "a1" }, now);
    const later = new Date(now.getTime() + 60_000);
    expect(await confirmAllProposals(ctx, later)).toEqual({ confirmed: 1, skipped: 0 });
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
    expect(await ctx.store.list("proposal:")).toEqual([]);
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
