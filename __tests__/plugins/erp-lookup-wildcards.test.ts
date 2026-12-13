/**
 * The ERP connectors look up users, contacts and accounts by exact value,
 * ignoring case. "_" and "%" in that value are ordinary characters, not
 * patterns. A deleted contact is not found. DB-backed: CI runs it in the integration job, not the fast one.
 */
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn().mockResolvedValue(undefined) } }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { createDataApi } from "@/lib/plugins/data-api";
import type { Permission } from "@nextcrm/plugin-sdk";
import { company, mk as mkOdoo, odoo, person } from "@/plugins/odoo-connector/__tests__/helpers";
import { runSync } from "@/plugins/odoo-connector/sync";
import { mk as mkOxo } from "@/plugins/oxo-erp-connector/__tests__/helpers";
import { matchAccount } from "@/plugins/oxo-erp-connector/match";

const tag = randomUUID().slice(0, 8);
const now = new Date("2026-12-12T09:00:00Z");
const permissions: Permission[] = ["accounts:read", "accounts:write", "contacts:read", "contacts:write", "users:read"];

/** The connector's test context with its CRM tables on Postgres. */
function onPostgres<T extends { data: unknown }>(ctx: T): T {
  const { accounts, contacts, users } = createDataApi("erp-lookup-test", permissions);
  Object.assign(ctx.data as object, { accounts, contacts, users });
  return ctx;
}

const user = (email: string) =>
  prismadb.users.create({ data: { name: `Rep ${tag}`, email, role: "user", userStatus: "ACTIVE" } });
const account = (name: string) =>
  prismadb.crm_Accounts.create({ data: { v: 0, name, billing_postal_code: "11000" } });

afterAll(async () => {
  await prismadb.crm_Contacts.deleteMany({ where: { email: { contains: tag } } });
  await prismadb.crm_Accounts.deleteMany({ where: { name: { contains: tag } } });
  await prismadb.users.deleteMany({ where: { email: { contains: tag } } });
  await prismadb.$disconnect();
});

describe.each([
  ["_", "u"],
  ["%", "p"],
])("a value with %s", (char, key) => {
  const value = `${key}a${char}b-${tag}`;
  const similar = `${key}axb-${tag}`;

  it("finds the Odoo salesperson's own user, whatever the case", async () => {
    const sync = async (id: number) => {
      const name = `Co ${value} ${id}`;
      const { ctx, client } = mkOdoo([]);
      ctx.http.fetch = odoo([company(id, { name, user_id: [9, "Rep"] })], [{ id: 9, login: `${value}@X.example`, email: false }]);
      await runSync(onPostgres(ctx), client, now);
      return prismadb.crm_Accounts.findFirstOrThrow({ where: { name } });
    };

    await user(`${similar}@x.example`);
    expect((await sync(1)).assigned_to).toBeNull();

    const own = await user(`${value.toUpperCase()}@x.example`);
    expect((await sync(2)).assigned_to).toBe(own.id);
  });

  it("updates the Odoo person's own contact, whatever the case", async () => {
    const syncTo = async (email: string) => {
      const name = `People ${email}`;
      const { ctx, client } = mkOdoo([company(1, { name }), person(2, 1, { name: "Jan Odoo", email: `${value}@x.example` })]);
      const { id: accountsIDs } = await account(name);
      await ctx.store.set("partner:1", { accountId: accountsIDs });
      await prismadb.crm_Contacts.create({ data: { v: 0, last_name: "Crm", email, accountsIDs } });
      await runSync(onPostgres(ctx), client, now);
      const rows = await prismadb.crm_Contacts.findMany({ where: { accountsIDs } });
      return rows.map((c) => c.last_name).sort();
    };

    // Another person's contact stays as it was and the Odoo person gets a new one.
    expect(await syncTo(`${similar}@x.example`)).toEqual(["Crm", "Odoo"]);
    expect(await syncTo(`${value.toUpperCase()}@x.example`)).toEqual(["Odoo"]);
  });

  it("matches an OXO ERP customer only to the account of that name, whatever the case", async () => {
    const ctx = onPostgres(mkOxo().ctx);
    const match = () =>
      matchAccount(ctx, 1, { name: `Bar ${value}`, billing_postal_code: "110 00" } as Parameters<typeof matchAccount>[2], new Map());

    await account(`Bar ${similar}`);
    expect(await match()).toEqual({ kind: "new" });

    const own = await account(`BAR ${value.toUpperCase()}`);
    expect(await match()).toEqual({ kind: "name", accountId: own.id });
  });
});

describe("an Odoo person and a deleted contact", () => {
  const deletedAt = new Date("2026-12-01T00:00:00Z");
  const setup = async (key: string) => {
    const name = `Deleted ${key} ${tag}`;
    const email = `${key}-${tag}@x.example`;
    const { id: accountsIDs } = await account(name);
    const old = await prismadb.crm_Contacts.create({ data: { v: 0, last_name: "Old", email, accountsIDs, deletedAt } });
    const jan = person(2, 1, { name: "Jan Odoo", email, function: "Buyer" });
    const { ctx, client } = mkOdoo([company(1, { name }), jan]);
    await ctx.store.set("partner:1", { accountId: accountsIDs });
    onPostgres(ctx);
    const contacts = async () =>
      (await prismadb.crm_Contacts.findMany({ where: { accountsIDs }, orderBy: { deletedAt: "asc" } }))
        .map((c) => [c.last_name, c.position, c.deletedAt !== null]);
    return { ctx, old, jan, sync: (at = now) => runSync(ctx, client, at), contacts };
  };

  it("a person new to the CRM gets a new contact", async () => {
    const { sync, contacts } = await setup("new");
    await sync();
    expect(await contacts()).toEqual([["Old", null, true], ["Odoo", "Buyer", false]]);
  });

  it("a person whose own contact was deleted later stays with it: it is updated, not restored or replaced", async () => {
    const { ctx, old, jan, sync, contacts } = await setup("linked");
    await ctx.store.set("contact:2", { contactId: old.id });
    await sync();
    expect(await contacts()).toEqual([["Odoo", "Buyer", true]]);
    Object.assign(jan, { function: "Head buyer", write_date: "2026-12-12 09:00:30" });
    await sync(new Date(now.getTime() + 60_000));
    expect(await contacts()).toEqual([["Odoo", "Head buyer", true]]);
  });
});
