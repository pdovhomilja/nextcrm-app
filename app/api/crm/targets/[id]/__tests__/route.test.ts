// The enrichment PATCH writes through lib/crm/targets/service.ts, so it shares
// the target scope, the soft-delete refusal, the audit row and crm/target.saved
// with the form and MCP. Prisma is mocked; the scope check and service run for real.
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn(async () => undefined) } }));
jest.mock("@/lib/audit-log", () => ({
  ...jest.requireActual("@/lib/audit-log"),
  writeAuditLog: jest.fn(async () => undefined),
}));
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    crm_campaigns: { count: jest.fn(async () => 0) },
    crm_Targets: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  },
}));
jest.mock("@/lib/enrichment/presets/target-fields", () => ({
  FIELD_MAP: { website: "company_website" },
}));

import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { writeAuditLog } from "@/lib/audit-log";
import { PATCH } from "../route";

const db = prismadb as unknown as Record<string, Record<string, jest.Mock>>;
const ID = "33333333-3333-4333-8333-333333333333";
let stored: Record<string, unknown>;
const matches = (where: Record<string, unknown>) =>
  Object.entries(where).every(([k, v]) => (stored[k] ?? null) === v);

function makeReq(body: unknown) {
  return new NextRequest(`http://localhost/api/crm/targets/${ID}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}
const patch = () => PATCH(makeReq({ enrichmentFields: { website: "https://w.example" } }), { params: Promise.resolve({ id: ID }) });

function signIn(id: string, role: string) {
  (getSession as jest.Mock).mockResolvedValue({ user: { id } });
  db.users.findUnique.mockResolvedValue({ id, role });
}

beforeEach(() => {
  jest.clearAllMocks();
  stored = { id: ID, last_name: "Doe", company_website: null, created_by: "u1", deletedAt: null };
  db.crm_Targets.findFirst.mockImplementation(async ({ where }) => (matches(where) ? stored : null));
  db.crm_Targets.findUnique.mockImplementation(async ({ where }) => (matches(where) ? stored : null));
  db.crm_Targets.update.mockImplementation(async ({ data }) => ({ ...stored, ...data }));
});

describe("PATCH /api/crm/targets/[id]", () => {
  it("401 when unauthenticated", async () => {
    (getSession as jest.Mock).mockResolvedValue(null);
    expect((await patch()).status).toBe(401);
  });

  it("404 when user does not own the target", async () => {
    signIn("u2", "user");
    expect((await patch()).status).toBe(404);
    expect(db.crm_Targets.update).not.toHaveBeenCalled();
  });

  it("404 for a soft-deleted target, for a manager too", async () => {
    stored.deletedAt = new Date();
    signIn("m1", "manager");
    expect((await patch()).status).toBe(404);
    expect(db.crm_Targets.update).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });

  it("user owning the target succeeds, with an audit row and crm/target.saved", async () => {
    signIn("u1", "user");
    expect((await patch()).status).toBe(200);
    expect(db.crm_Targets.update.mock.calls[0][0].data).toEqual({ company_website: "https://w.example", updatedBy: "u1" });
    expect((writeAuditLog as jest.Mock).mock.calls.map(([p]) => p)).toEqual([{
      entityType: "target", entityId: ID, action: "updated", userId: "u1",
      changes: [{ field: "company_website", old: null, new: "https://w.example" }],
    }]);
    expect((inngest.send as jest.Mock).mock.calls.map(([e]) => e)).toEqual([{ name: "crm/target.saved", data: { record_id: ID } }]);
  });

  it("manager succeeds on any target", async () => {
    signIn("m1", "manager");
    expect((await patch()).status).toBe(200);
  });
});
