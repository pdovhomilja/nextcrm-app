jest.mock("@/inngest/client", () => ({
  inngest: { createFunction: jest.fn((_config: unknown, handler: unknown) => handler) },
}));
const send = jest.fn();
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn(async () => ({ emails: { send } })) }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn(async () => ({ email: "rep@x.example" })), findMany: jest.fn(async () => [{ email: "admin@x.example" }]) },
    crm_Opportunities: { findMany: jest.fn(async () => [{ id: "o1", name: "Secret deal", assigned_to: "u1" }]), update: jest.fn() },
    crm_TargetLists: { findFirst: jest.fn(async () => ({ id: "l1" })) },
    targetsToTargetLists: { createMany: jest.fn() },
  },
}));
jest.mock("@/lib/audit-log", () => ({ writeAuditLog: jest.fn() }));
jest.mock("@/lib/crm/funnel-settings", () => ({ getFunnelSettings: jest.fn(async () => ({ killAfterDays: 30 })) }));
jest.mock("@/lib/crm/client-activity", () => ({ getLastClientActivity: jest.fn(async () => null) }));
jest.mock("@/lib/crm/funnel-timers", () => ({ isKillDue: () => true }));
jest.mock("@/lib/crm/recycle", () => ({ findRecycleCandidates: jest.fn(async () => ["t1"]), RECYCLED_LIST_NAME: "Recycled" }));

import { killRule } from "@/inngest/functions/crm/kill-rule";
import { recycleTargets } from "@/inngest/functions/crm/recycle-targets";

const step = { run: async (_id: string, fn: () => unknown) => fn() };
const run = (fn: unknown) => (fn as (ctx: { step: unknown }) => Promise<unknown>)({ step });

let log: jest.SpyInstance;
beforeEach(() => {
  send.mockReset().mockResolvedValue({ data: null, error: { name: "validation_error", statusCode: 403, message: "raw text" } });
  log = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => log.mockRestore());

it("closes the deal and logs only the code when Resend refuses the notice", async () => {
  expect(await run(killRule)).toEqual({ checked: 1, closed: 1 });
  expect(send).toHaveBeenCalledTimes(1);
  expect(log.mock.calls).toEqual([["[killRule] email not sent: validation_error"]]);
});

it("recycles the targets and logs only the code when Resend refuses the digest", async () => {
  expect(await run(recycleTargets)).toEqual({ recycled: 1 });
  expect(log.mock.calls).toEqual([["[recycleTargets] email not sent: validation_error"]]);
});
