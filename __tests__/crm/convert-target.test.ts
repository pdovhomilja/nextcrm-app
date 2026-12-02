/**
 * convertTarget creates the account and the contact through the account and contact
 * services, in one transaction: the audit rows and the saved events come only after
 * it has committed, and a failure leaves no account, no contact and an unconverted
 * target. DB-backed: CI runs it in the integration job.
 *
 * Fixture: owner O (role user) created every target; rep R (role user) owns nothing.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/crm/contacts/service", () => {
  const actual = jest.requireActual("@/lib/crm/contacts/service");
  return { ...actual, createContact: jest.fn(actual.createContact) };
});

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { inngest } from "@/inngest/client";
import { createContact } from "@/lib/crm/contacts/service";
import { convertTarget } from "@/actions/crm/targets/convert-target";

const tag = randomUUID().slice(0, 8);
const U = { owner: randomUUID(), rep: randomUUID() };
const T = { plain: randomUUID(), afterFail: randomUUID(), failing: randomUUID(), denied: randomUUID(), deleted: randomUUID() };
const as = (who: keyof typeof U) => (getSession as jest.Mock).mockResolvedValue({ user: { id: U[who] } });
const send = inngest.send as unknown as jest.Mock;
const created: { accounts: string[]; contacts: string[] } = { accounts: [], contacts: [] };

beforeAll(async () => {
  await prismadb.users.createMany({
    data: [
      { id: U.owner, email: `o-${tag}@ctc.test`, name: `o-${tag}`, role: "user", userStatus: "ACTIVE" },
      { id: U.rep, email: `r-${tag}@ctc.test`, name: `r-${tag}`, role: "user", userStatus: "ACTIVE" },
    ],
  });
  await prismadb.crm_Targets.createMany({
    data: Object.entries(T).map(([k, id]) => ({
      id,
      first_name: "Jana",
      last_name: `${k}-${tag}`,
      company: `Co ${k}-${tag}`,
      company_email: `${k}-${tag}@co.test`,
      city: "Brno",
      country: "CZ",
      employees: "42",
      position: "CTO",
      social_x: "@jana",
      created_by: U.owner,
      deletedAt: k === "deleted" ? new Date() : null,
    })),
  });
});

beforeEach(() => send.mockClear());

afterAll(async () => {
  const ids = [...created.accounts, ...created.contacts];
  await prismadb.crm_AuditLog.deleteMany({ where: { entityId: { in: ids } } });
  await prismadb.crm_Targets.deleteMany({ where: { id: { in: Object.values(T) } } });
  await prismadb.crm_Contacts.deleteMany({ where: { id: { in: created.contacts } } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: { in: created.accounts } } });
  await prismadb.users.deleteMany({ where: { id: { in: Object.values(U) } } });
  await prismadb.$disconnect();
});

const events = () => send.mock.calls.map(([e]) => `${e.name} ${e.data.record_id}`).sort();
const audits = (ids: string[]) =>
  prismadb.crm_AuditLog.findMany({ where: { entityId: { in: ids } }, select: { entityType: true, entityId: true, action: true, userId: true } });

describe("convertTarget", () => {
  it("creates the account and the contact the way the services do: owner, audit rows, saved events", async () => {
    as("owner");
    const res = await convertTarget(T.plain);
    if ("error" in res) throw new Error(res.error);
    if (!res.contactId) throw new Error("expected a contact");
    created.accounts.push(res.accountId);
    created.contacts.push(res.contactId);

    const account = await prismadb.crm_Accounts.findUniqueOrThrow({ where: { id: res.accountId } });
    expect(account).toMatchObject({
      name: `Co plain-${tag}`, email: `plain-${tag}@co.test`, billing_city: "Brno", billing_country: "CZ",
      employees: "42", status: "Active", assigned_to: U.owner, createdBy: U.owner, updatedBy: U.owner, partnerUserId: null,
    });
    const contact = await prismadb.crm_Contacts.findUniqueOrThrow({ where: { id: res.contactId } });
    expect(contact).toMatchObject({
      first_name: "Jana", last_name: `plain-${tag}`, position: "CTO", social_twitter: "@jana",
      accountsIDs: res.accountId, assigned_to: U.owner, createdBy: U.owner, updatedBy: U.owner,
    });
    const target = await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: T.plain } });
    expect(target).toMatchObject({ converted_account_id: res.accountId, converted_contact_id: res.contactId, updatedBy: U.owner });
    expect(target.converted_at).not.toBeNull();

    expect(await audits([res.accountId, res.contactId])).toEqual(
      expect.arrayContaining([
        { entityType: "account", entityId: res.accountId, action: "created", userId: U.owner },
        { entityType: "contact", entityId: res.contactId, action: "created", userId: U.owner },
      ]),
    );
    expect(events()).toEqual([`crm/account.saved ${res.accountId}`, `crm/contact.saved ${res.contactId}`]);
  });

  it("a failing step after the commit does not stop the later ones, and the committed conversion succeeds", async () => {
    as("owner");
    send.mockImplementationOnce(() => {
      throw new Error("event bus down");
    });
    const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await convertTarget(T.afterFail);
    if ("error" in res) throw new Error(res.error);
    if (!res.contactId) throw new Error("expected a contact");
    created.accounts.push(res.accountId);
    created.contacts.push(res.contactId);

    const target = await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: T.afterFail } });
    expect(target).toMatchObject({ converted_account_id: res.accountId, converted_contact_id: res.contactId });
    expect(await audits([res.accountId, res.contactId])).toEqual(
      expect.arrayContaining([
        { entityType: "account", entityId: res.accountId, action: "created", userId: U.owner },
        { entityType: "contact", entityId: res.contactId, action: "created", userId: U.owner },
      ]),
    );
    expect(events()).toEqual([`crm/account.saved ${res.accountId}`, `crm/contact.saved ${res.contactId}`]);
    expect(logged).toHaveBeenCalledWith("[crmTransaction] after-commit step failed:", expect.any(Error));
    logged.mockRestore();
  });

  it("rolls everything back when the contact fails after both rows were written: no rows, no audit, no events", async () => {
    as("owner");
    const real = jest.requireActual("@/lib/crm/contacts/service").createContact;
    let written: { id: string; accountsIDs: string | null } | undefined;
    (createContact as jest.Mock).mockImplementationOnce(async (...args: unknown[]) => {
      written = await real(...args);
      throw new Error("contact write failed");
    });
    jest.spyOn(console, "error").mockImplementationOnce(() => undefined);

    expect(await convertTarget(T.failing)).toEqual({ error: "Failed to convert target" });

    expect(written?.accountsIDs).toBeTruthy();
    const ids = [written!.accountsIDs!, written!.id];
    expect(await prismadb.crm_Accounts.findUnique({ where: { id: ids[0] } })).toBeNull();
    expect(await prismadb.crm_Contacts.findUnique({ where: { id: ids[1] } })).toBeNull();
    expect(await audits(ids)).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    const target = await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: T.failing } });
    expect(target).toMatchObject({ converted_at: null, converted_account_id: null, converted_contact_id: null });
  });

  it("refuses a caller who cannot write the target and leaves it unconverted", async () => {
    as("rep");
    expect(await convertTarget(T.denied)).toEqual({ error: "Forbidden" });
    const target = await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: T.denied } });
    expect(target.converted_at).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a soft-deleted target", async () => {
    as("owner");
    expect(await convertTarget(T.deleted)).toEqual({ error: "Target not found" });
    const target = await prismadb.crm_Targets.findUniqueOrThrow({ where: { id: T.deleted } });
    expect(target.converted_at).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  // A company-only target (last_name "", no first name) names no person, so it converts to the account
  // alone: no contact, never one named after the company or with a blank name.
  it("converts a company-only target to an account with no contact, and a second call returns the same", async () => {
    as("owner");
    const id = randomUUID();
    const company = `Solo-${tag}`;
    await prismadb.crm_Targets.create({
      data: { id, first_name: "  ", last_name: "", company, company_email: `solo-${tag}@co.test`, created_by: U.owner },
    });
    try {
      const res = await convertTarget(id);
      if ("error" in res) throw new Error(res.error);
      created.accounts.push(res.accountId);
      expect(res.contactId).toBeNull();

      const account = await prismadb.crm_Accounts.findUniqueOrThrow({ where: { id: res.accountId } });
      expect(account).toMatchObject({ name: company, email: `solo-${tag}@co.test`, assigned_to: U.owner, createdBy: U.owner });
      expect(await prismadb.crm_Contacts.findMany({ where: { OR: [{ last_name: company }, { accountsIDs: res.accountId }] } })).toEqual([]);
      const target = await prismadb.crm_Targets.findUniqueOrThrow({ where: { id } });
      expect(target).toMatchObject({ converted_account_id: res.accountId, converted_contact_id: null, updatedBy: U.owner });
      expect(target.converted_at).not.toBeNull();
      expect(events()).toEqual([`crm/account.saved ${res.accountId}`]);

      // Idempotent: a converted account-only target answers the same ids and writes nothing more.
      send.mockClear();
      expect(await convertTarget(id)).toEqual({ accountId: res.accountId, contactId: null });
      expect(await prismadb.crm_Accounts.findMany({ where: { name: company } })).toHaveLength(1);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await prismadb.crm_Targets.delete({ where: { id } });
    }
  });

  // A first-name-only target names a person, but a contact needs a last name: the first name becomes it,
  // never a blank last name and never the company's.
  it("converts a first-name-only target to a contact named by that first name", async () => {
    as("owner");
    const id = randomUUID();
    const company = `First-${tag}`;
    await prismadb.crm_Targets.create({
      data: { id, first_name: " Jan ", last_name: "", company, created_by: U.owner },
    });
    try {
      const res = await convertTarget(id);
      if ("error" in res) throw new Error(res.error);
      created.accounts.push(res.accountId);
      if (!res.contactId) throw new Error("expected a contact");
      created.contacts.push(res.contactId);

      const contact = await prismadb.crm_Contacts.findUniqueOrThrow({ where: { id: res.contactId } });
      expect(contact).toMatchObject({ first_name: null, last_name: "Jan", accountsIDs: res.accountId });
    } finally {
      await prismadb.crm_Targets.delete({ where: { id } });
    }
  });
});
