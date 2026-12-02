// Two admin restores of the same soft-deleted record, on Postgres. Both read
// the record while it is still deleted (a barrier holds each read until both
// have run), then both write. Exactly one restore may win: the other is
// refused as a restore of a live record is, with no second audit row or event.

jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { restoreAccount } from "@/lib/crm/accounts/service";
import { restoreContact } from "@/lib/crm/contacts/service";
import { restoreLead } from "@/lib/crm/leads/service";
import { restoreOpportunity } from "@/lib/crm/opportunities/service";
import { restoreContract } from "@/lib/crm/contracts/service";
import { restoreTarget } from "@/lib/crm/targets/service";
import { restoreTargetList } from "@/lib/crm/target-lists/service";
import { restoreProduct } from "@/lib/crm/products/service";

const tag = randomUUID().slice(0, 8);
const U = randomUUID();
// The service checks the role it is given; the stored user stays a plain user.
const ADMIN = { id: U, role: "admin" as const };
const CURRENCY = `Q${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`;
const db = prismadb as unknown as Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>>;

type Restore = (user: typeof ADMIN, id: string) => Promise<unknown>;
const CASES: [string, string, Restore, Record<string, unknown>][] = [
  ["account", "crm_Accounts", restoreAccount, { v: 0, name: `rr-${tag}` }],
  ["contact", "crm_Contacts", restoreContact, { last_name: `rr-${tag}` }],
  ["lead", "crm_Leads", restoreLead, { lastName: `rr-${tag}` }],
  ["opportunity", "crm_Opportunities", restoreOpportunity, { name: `rr-${tag}` }],
  ["contract", "crm_Contracts", restoreContract, { v: 0, title: `rr-${tag}`, value: 1 }],
  ["target", "crm_Targets", restoreTarget, { last_name: `rr-${tag}` }],
  ["target_list", "crm_TargetLists", restoreTargetList, { name: `rr-${tag}` }],
  ["product", "crm_Products", restoreProduct, { name: `rr-${tag}`, type: "PRODUCT", unit_price: 1, currency: CURRENCY }],
];
const created: [string, string][] = [];

beforeAll(async () => {
  await prismadb.users.create({
    data: { id: U, email: `rr-${tag}@restore.test`, name: `rr-${tag}`, role: "user", userStatus: "ACTIVE" },
  });
  await prismadb.currency.create({ data: { code: CURRENCY, name: `rr-${tag}`, symbol: "Q" } });
});

afterAll(async () => {
  for (const [model, id] of created) await db[model].deleteMany({ where: { id } });
  await prismadb.crm_AuditLog.deleteMany({ where: { userId: U } });
  await prismadb.currency.deleteMany({ where: { code: CURRENCY } });
  await prismadb.users.deleteMany({ where: { id: U } });
});

describe.each(CASES)("restore %s", (entityType, model, restore, data) => {
  it("two parallel restores of one id: one wins, the other is refused, one audit row", async () => {
    const id = randomUUID();
    await db[model].create({ data: { id, ...data, deletedAt: new Date(), deletedBy: U } });
    created.push([model, id]);
    (inngest.send as jest.Mock).mockClear();

    // Hold each pre-read until both restores have read the deleted row.
    const delegate = db[model];
    const realFind = delegate.findUnique.bind(delegate);
    let arrived = 0;
    let release!: () => void;
    const bothRead = new Promise<void>((r) => (release = r));
    const spy = jest.spyOn(delegate, "findUnique").mockImplementation(async (...args: unknown[]) => {
      const row = await realFind(...args);
      if (++arrived === 2) release();
      await bothRead;
      return row;
    });

    const results = await Promise.allSettled([restore(ADMIN, id), restore(ADMIN, id)]);
    spy.mockRestore();

    expect(arrived).toBe(2);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((refused.reason as { code?: string }).code).toBe("forbidden");
    const row = (await delegate.findUnique({ where: { id }, select: { deletedAt: true } })) as { deletedAt: Date | null };
    expect(row.deletedAt).toBeNull();
    expect(await prismadb.crm_AuditLog.count({ where: { entityType, entityId: id, action: "restored" } })).toBe(1);
    expect((inngest.send as jest.Mock).mock.calls.length).toBe(entityType === "product" ? 1 : 0);
  });
});
