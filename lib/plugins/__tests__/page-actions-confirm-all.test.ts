jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({ prismadb: { users: { findUnique: jest.fn() } } }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getLocale: jest.fn(async () => "en") }));
jest.mock("@/lib/plugins/state", () => ({ getPluginState: jest.fn(async () => ({ status: "ENABLED" })) }));
jest.mock("@/lib/plugins/context", () => ({ createPluginContext: jest.fn() }));
jest.mock("@/lib/plugins/log", () => ({ writePluginLog: jest.fn() }));

import { createTestContext } from "@nextcrm/plugin-sdk/testing";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { createPluginContext } from "@/lib/plugins/context";
import { runPluginPageActionAction } from "@/app/[locale]/(routes)/p/_actions/page-actions";

const as = (role: string) => {
  (getSession as jest.Mock).mockResolvedValue({ user: { id: "u1" } });
  ((prismadb as any).users.findUnique as jest.Mock).mockResolvedValue({ id: "u1", role, userStatus: "ACTIVE" });
};

// The real plugin registry: the action and its roles come from each plugin's own definition.
describe.each([
  ["odoo-connector", { partnerId: 1 }],
  ["oxo-erp-connector", { customerId: 1 }],
])("%s Confirm all through the host", (id, ids) => {
  it("refuses a user who is not a manager or admin; the open proposal stays undecided", async () => {
    const ctx = createTestContext({ pluginId: id, data: { accounts: [{ id: "a1", name: "Acc", deletedAt: null }] } });
    await ctx.store.set("proposal:1", { ...ids, name: "Co 1", accountId: "a1", reason: "number", foundAt: "2026-10-13T08:00:00.000Z" });
    (createPluginContext as jest.Mock).mockResolvedValue(ctx);
    as("user");
    await expect(runPluginPageActionAction(id, "confirmAll", {})).resolves.toEqual({ ok: false, error: "Forbidden" });
    expect(await ctx.store.list("confirmed:")).toEqual([]);
    expect(await ctx.store.get("proposal:1")).toEqual(expect.not.objectContaining({ decided: expect.anything() }));
    // The same caller as a manager does confirm it: the refusal above is the role check, not a broken setup.
    as("manager");
    await expect(runPluginPageActionAction(id, "confirmAll", {})).resolves.toMatchObject({ ok: true });
    expect(await ctx.store.list("confirmed:")).toHaveLength(1);
  });
});
