import plugin from "../plugin";

it("declares a read-only Odoo connector", () => {
  expect([plugin.id, plugin.version, plugin.sdk]).toEqual(["odoo-connector", "0.6.0", "^0.2.7"]);
  expect(plugin.permissions).toEqual(["http", "accounts:read", "accounts:write", "contacts:read", "contacts:write", "users:read", "notify", "products:read", "products:write", "priceLists:read", "priceLists:write", "orders:read", "orders:write"]);
  expect(Object.keys(plugin.settings.shape)).toEqual(["url", "database", "syncMinutes", "defaultCountry", "dryRun", "priceLists", "sendOrders", "fillOwners", "timeZone"]);
  expect(Object.keys(plugin.secrets.shape)).toEqual(["apiKey"]);
  expect(plugin.extensions.crons.map((c) => [c.id, c.schedule])).toEqual([["sync", "*/5 * * * *"]]);
  expect(plugin.extensions.adminActions.map((a) => a.id)).toEqual(["test", "sync", "lists", "compare"]);
  expect(plugin.extensions.pages.map((p) => [p.path, p.roles, p.nav?.label])).toEqual([["needs-owner", ["manager", "admin"], "needsOwner.nav"], ["link-proposals", ["manager", "admin"], "proposals.nav"]]);
  expect(plugin.extensions.pageActions.map((a) => [a.id, a.roles])).toEqual([["confirm", ["manager", "admin"]], ["reject", ["manager", "admin"]], ["confirmAll", ["manager", "admin"]]]);
  expect(plugin.extensions.accountPanels.map((p) => p.id)).toEqual(["odoo"]);
  expect(plugin.extensions.accountTabs.map((t) => [t.id, t.title])).toEqual([["odoo", "tab.title"]]);
  expect(typeof plugin.onInstall).toBe("function");
});

it("never fails an install", async () => {
  const log: string[] = [];
  const ctx = { settings: { url: "https://x", database: "d", dryRun: true, syncMinutes: 15, defaultCountry: "CZ" }, secrets: { apiKey: "k" },
    http: { fetch: async () => new Response("{}", { status: 401 }) }, store: { get: async () => null, set: async () => {}, delete: async () => {}, list: async () => [] },
    log: { info: () => {}, warn: () => {}, debug: () => {}, error: (m: string) => log.push(m) }, notify: async () => {}, t: (k: string) => k } as never;
  await expect(plugin.onInstall!(ctx)).resolves.toBeUndefined();
  expect(log.some((m) => m.includes("Sync failed") || m.includes("Install sync failed"))).toBe(true);
});
