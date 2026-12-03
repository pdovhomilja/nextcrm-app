// The restore action answers "Forbidden" for an id the service refuses
// (missing, or a target that is not deleted) and writes nothing.
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn().mockResolvedValue({ user: { id: "a1" } }) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/inngest/client", () => ({ inngest: { send: jest.fn() } }));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn(), diffObjects: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn().mockResolvedValue({ id: "a1", role: "admin" }) },
    // findFirst: delete's scope check, which finds the target for an admin.
    crm_Targets: { findFirst: jest.fn().mockResolvedValue({ id: "T" }), findUnique: jest.fn(), update: jest.fn() },
  },
}));

import { prismadb } from "@/lib/prisma";
import { writeAuditLog } from "@/lib/audit-log";
import { restoreTarget } from "@/actions/crm/targets/restore-target";

const t = prismadb.crm_Targets as unknown as Record<string, jest.Mock>;

beforeEach(() => jest.clearAllMocks());

it("refuses a live target and a missing id", async () => {
  t.findUnique.mockResolvedValueOnce({ id: "T", deletedAt: null }).mockResolvedValueOnce(null);
  await expect(restoreTarget("T")).resolves.toEqual({ error: "Forbidden" });
  await expect(restoreTarget("missing")).resolves.toEqual({ error: "Forbidden" });
  expect(t.update).not.toHaveBeenCalled();
  expect(writeAuditLog).not.toHaveBeenCalled();
});

it("restores a deleted target", async () => {
  t.findUnique.mockResolvedValueOnce({ id: "T", deletedAt: new Date() });
  t.update.mockResolvedValueOnce({ id: "T", deletedAt: null });
  await expect(restoreTarget("T")).resolves.toEqual({ success: true });
  expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "target", action: "restored" }));
});
