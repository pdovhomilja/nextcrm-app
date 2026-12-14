const send = jest.fn(async (): Promise<unknown> => ({ data: { id: "m1" }, error: null }));
jest.mock("@/lib/resend", () => ({ __esModule: true, default: jest.fn(async () => ({ emails: { send } })) }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_SystemSettings: { findUnique: jest.fn(async () => null) },
    users: { findMany: jest.fn(async () => [{ email: "a@oxo.test" }, { email: "b@oxo.test" }, { email: null }]) },
  },
}));

import { notifyApprovers } from "@/lib/orders/notify";

it("sends one approval mail per manager, so managers don't see each other's addresses (F4)", async () => {
  await notifyApprovers({ id: "o1", number: "ORD-1" });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.map((c: unknown[]) => (c[0] as { to: string[] }).to)).toEqual([["a@oxo.test"], ["b@oxo.test"]]);
});

it("mails the other managers and logs only the code when Resend refuses one", async () => {
  send.mockClear();
  send.mockResolvedValueOnce({ data: null, error: { name: "validation_error", statusCode: 422, message: "raw text" } });
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  await notifyApprovers({ id: "o1", number: "ORD-1" });
  expect(send).toHaveBeenCalledTimes(2);
  expect(log.mock.calls).toEqual([["[orders] email not sent: validation_error"]]);
  log.mockRestore();
});
