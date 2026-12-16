/**
 * A contact created with a contact type, against a real Postgres. DB-backed: CI runs it in the integration job.
 * The type is a row of crm_Contact_Types (CRM settings); the contact keeps its id.
 */
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/sendmail", () => ({ __esModule: true, default: jest.fn(async () => undefined) }));

import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { createContact } from "@/actions/crm/contacts/create-contact";

const tag = randomUUID().slice(0, 8);
const userId = randomUUID();
let typeId: string;

beforeAll(async () => {
  await prismadb.users.create({ data: { id: userId, email: `type-${tag}@contact.test`, role: "user", userStatus: "ACTIVE" } });
  typeId = (await prismadb.crm_Contact_Types.create({ data: { name: `Partner ${tag}` } })).id;
  (getSession as jest.Mock).mockResolvedValue({ user: { id: userId, name: "x", userLanguage: "en" } });
});

afterAll(async () => {
  await prismadb.crm_Contacts.deleteMany({ where: { contact_type_id: typeId } });
  await prismadb.crm_Contact_Types.delete({ where: { id: typeId } });
  await prismadb.users.delete({ where: { id: userId } });
});

describe("creating a contact with a contact type", () => {
  it("stores the type", async () => {
    const result = await createContact({ last_name: `Typed ${tag}`, contact_type_id: typeId });
    expect(result).not.toHaveProperty("error");
    const stored = await prismadb.crm_Contacts.findFirst({ where: { last_name: `Typed ${tag}` }, select: { contact_type: { select: { name: true } } } });
    expect(stored?.contact_type?.name).toBe(`Partner ${tag}`);
  });
});
