/**
 * The archived-record page's guard (getArchivedAccount / getArchivedContact): a user
 * the record's restore allows gets the archived record with who archived it and when;
 * everyone else gets null, so the page renders the same "not found" as for a missing
 * id. DB-backed: CI runs it in the integration job.
 *
 * Fixture: plain users `rep` (owns the records) and `other`, a manager `boss`, an
 * `admin`, and a `partner` who is the partner of rep's account (and so of its
 * contact). Each kind has an archived record of rep's (archived by boss), one with
 * no deletedBy, and a live one. The session is mocked; the role comes from the DB.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { getArchivedAccount } from "@/actions/crm/get-archived-account";
import { getArchivedContact } from "@/actions/crm/get-archived-contact";
import { getAccount } from "@/actions/crm/get-account";
import { getContact } from "@/actions/crm/get-contact";
import { restoreAccount } from "@/actions/crm/accounts/restore-account";
import { restoreContact } from "@/actions/crm/contacts/restore-contact";

const tag = randomUUID().slice(0, 8);
const ROLES = { rep: "user", other: "user", boss: "manager", admin: "admin", partner: "partner" } as const;
type Who = keyof typeof ROLES;
const U = Object.fromEntries(Object.keys(ROLES).map((k) => [k, randomUUID()])) as Record<Who, string>;
const ACC = { archived: randomUUID(), noDeleter: randomUUID(), live: randomUUID(), restore: randomUUID() };
const CON = { archived: randomUUID(), noDeleter: randomUUID(), live: randomUUID(), restore: randomUUID() };
const DELETED_AT = new Date("2026-12-01T10:00:00Z");

const as = (who: Who) => (getSession as jest.Mock).mockResolvedValue({ user: { id: U[who] } });

beforeAll(async () => {
  await prismadb.users.createMany({
    data: (Object.keys(ROLES) as Who[]).map((k) => ({
      id: U[k], email: `${k}-${tag}@archived.test`, name: `${k}-${tag}`, role: ROLES[k], userStatus: "ACTIVE",
    })),
  });
  const owned = { assigned_to: U.rep, createdBy: U.rep };
  const archived = (deletedBy: string | null) => ({ deletedAt: DELETED_AT, deletedBy });
  await prismadb.crm_Accounts.createMany({
    data: [
      { id: ACC.archived, v: 0, name: `arch-${tag}`, email: `arch-${tag}@acme.test`, partnerUserId: U.partner, ...owned, ...archived(U.boss) },
      { id: ACC.noDeleter, v: 0, name: `nodel-${tag}`, ...owned, ...archived(null) },
      { id: ACC.live, v: 0, name: `live-${tag}`, partnerUserId: U.partner, ...owned },
      { id: ACC.restore, v: 0, name: `rest-${tag}`, ...owned, ...archived(U.rep) },
    ],
  });
  await prismadb.crm_Contacts.createMany({
    data: [
      { id: CON.archived, last_name: `arch-${tag}`, accountsIDs: ACC.live, ...owned, ...archived(U.boss) },
      { id: CON.noDeleter, last_name: `nodel-${tag}`, ...owned, ...archived(null) },
      { id: CON.live, last_name: `live-${tag}`, accountsIDs: ACC.live, ...owned },
      { id: CON.restore, last_name: `rest-${tag}`, ...owned, ...archived(U.rep) },
    ],
  });
});

afterAll(async () => {
  const ids = [...Object.values(ACC), ...Object.values(CON)];
  await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: ids } } });
  await prismadb.crm_Contacts.deleteMany({ where: { id: { in: Object.values(CON) } } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: Object.values(ACC) } } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(U) } } });
  await prismadb.$disconnect();
});

const KINDS = [
  ["account", getArchivedAccount, getAccount, restoreAccount, ACC, "crm_Accounts"],
  ["contact", getArchivedContact, getContact, restoreContact, CON, "crm_Contacts"],
] as const;

describe.each(KINDS)("archived %s page", (entityType, getArchived, getLive, restore, IDS, model) => {
  it.each(["rep", "boss", "admin"] as const)("%s (the restore allows) sees it, with who archived it and when", async (who) => {
    as(who);
    const found = await getArchived(IDS.archived);
    expect(found).not.toBeNull();
    expect(found!.record.id).toBe(IDS.archived);
    expect(found!.archivedAt.toISOString()).toBe(DELETED_AT.toISOString());
    expect(found!.archivedBy).toBe(`boss-${tag}`);
  });

  it("a user on someone else's record is refused: null, as for a missing id", async () => {
    as("other");
    expect(await getArchived(IDS.archived)).toBeNull();
  });

  it("a partner is refused, even on their own partner account's record", async () => {
    as("partner");
    expect(await getArchived(IDS.archived)).toBeNull();
    // The same partner reads the live record on that account: partners never restore, so the archived reader
    // does not admit them (no partner opt-in) and they get "not found".
    expect(await getLive(IDS.live)).not.toBeNull();
  });

  it("a live record is not shown as archived", async () => {
    as("admin");
    expect(await getArchived(IDS.live)).toBeNull();
  });

  it("a missing id is null", async () => {
    as("admin");
    expect(await getArchived(randomUUID())).toBeNull();
  });

  it("no session is null", async () => {
    (getSession as jest.Mock).mockResolvedValue(null);
    expect(await getArchived(IDS.archived)).toBeNull();
  });

  it("an unknown archiver reads as null, the record still shown", async () => {
    as("rep");
    const found = await getArchived(IDS.noDeleter);
    expect(found?.record.id).toBe(IDS.noDeleter);
    expect(found?.archivedBy).toBeNull();
  });

  it("Restore (the existing action) brings it back with its audit row; the page then shows the live record", async () => {
    as("rep");
    expect(await getArchived(IDS.restore)).not.toBeNull();
    expect(await restore(IDS.restore)).toEqual({ success: true });
    const row = await (prismadb as unknown as Record<string, { findUnique: (a: unknown) => Promise<{ deletedAt: Date | null }> }>)[model]
      .findUnique({ where: { id: IDS.restore } });
    expect(row.deletedAt).toBeNull();
    const audit = await prismadb.crm_AuditLog.findMany({ where: { entityId: IDS.restore, action: "restored" } });
    expect(audit).toEqual([expect.objectContaining({ entityType, userId: U.rep })]);
    expect(await getArchived(IDS.restore)).toBeNull();
    expect(await getLive(IDS.restore)).not.toBeNull();
  });
});
