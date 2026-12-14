jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    crm_Targets: { findMany: jest.fn() },
  },
}));
jest.mock("@/lib/api-keys", () => ({
  getApiKey: jest.fn().mockResolvedValue("sk-test"),
}));
jest.mock("@/inngest/client", () => ({
  inngest: { send: jest.fn().mockResolvedValue({ ids: ["1"] }) },
}));

import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { inngest } from "@/inngest/client";
import { getApiKey } from "@/lib/api-keys";
import { POST } from "../route";

const mockedGetSession = getSession as jest.MockedFunction<typeof getSession>;
const mockedUser = prismadb.users.findUnique as jest.MockedFunction<
  typeof prismadb.users.findUnique
>;
const mockedFindMany = prismadb.crm_Targets.findMany as jest.MockedFunction<
  typeof prismadb.crm_Targets.findMany
>;
const mockedSend = inngest.send as jest.MockedFunction<typeof inngest.send>;

function makeReq(body: unknown) {
  return new NextRequest("http://localhost/api/crm/targets/enrich-bulk", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.E2B_API_KEY = "e2b_test";
});

describe("POST /api/crm/targets/enrich-bulk", () => {
  it("401 unauth", async () => {
    mockedGetSession.mockResolvedValue(null as any);
    const res = await POST(makeReq({ targetIds: ["a"], fields: [{ name: "company_website" }] }));
    expect(res.status).toBe(401);
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("403 when any target id is unauthorized (fail-closed)", async () => {
    mockedGetSession.mockResolvedValue({ user: { id: "u" } } as any);
    mockedUser.mockResolvedValue({ id: "u", role: "user" } as any);
    mockedFindMany.mockResolvedValue([{ id: "a" }] as any);
    const res = await POST(
      makeReq({ targetIds: ["a", "b"], fields: [{ name: "company_website" }] }),
    );
    expect(res.status).toBe(403);
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("succeeds + sends Inngest event when all ids authorized", async () => {
    mockedGetSession.mockResolvedValue({ user: { id: "m" } } as any);
    mockedUser.mockResolvedValue({ id: "m", role: "manager" } as any);
    mockedFindMany.mockResolvedValue([{ id: "a" }, { id: "b" }] as any);
    const res = await POST(
      makeReq({ targetIds: ["a", "b"], fields: [{ name: "company_website" }] }),
    );
    expect(res.status).toBe(200);
    expect(mockedSend).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "enrich/targets.bulk",
        data: expect.objectContaining({
          targetIds: ["a", "b"],
          triggeredBy: "m",
        }),
      }),
    );
  });

  it("checks the keys the queued job uses (Anthropic + E2B), not OpenAI/Firecrawl", async () => {
    mockedGetSession.mockResolvedValue({ user: { id: "m" } } as any);
    mockedUser.mockResolvedValue({ id: "m", role: "manager" } as any);
    mockedFindMany.mockResolvedValue([{ id: "a" }] as any);
    await POST(makeReq({ targetIds: ["a"], fields: [{ name: "company_website" }] }));
    const providers = (getApiKey as jest.Mock).mock.calls.map((c) => c[0]);
    expect(providers).toEqual(["ANTHROPIC"]);
  });

  it("402 NO_API_KEY when no Anthropic key resolves", async () => {
    mockedGetSession.mockResolvedValue({ user: { id: "m" } } as any);
    mockedUser.mockResolvedValue({ id: "m", role: "manager" } as any);
    (getApiKey as jest.Mock).mockResolvedValueOnce(null);
    const res = await POST(makeReq({ targetIds: ["a"], fields: [{ name: "company_website" }] }));
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: "NO_API_KEY" });
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it("503 when E2B_API_KEY is not set", async () => {
    delete process.env.E2B_API_KEY;
    mockedGetSession.mockResolvedValue({ user: { id: "m" } } as any);
    mockedUser.mockResolvedValue({ id: "m", role: "manager" } as any);
    const res = await POST(makeReq({ targetIds: ["a"], fields: [{ name: "company_website" }] }));
    expect(res.status).toBe(503);
    expect(mockedSend).not.toHaveBeenCalled();
  });

  it.each([
    [[{ name: "industry" }, { name: "contacts" }], 200, undefined],
    [[{ name: "contacts" }], 200, undefined],
    [[{ name: "industry" }, { name: "number_of_boats" }], 400, "Unknown fields: number_of_boats"],
    [[{ name: "email" }], 400, "Unknown fields: email"],
  ])("fields %j -> %i", async (fields, status, error) => {
    mockedGetSession.mockResolvedValue({ user: { id: "m" } } as any);
    mockedUser.mockResolvedValue({ id: "m", role: "manager" } as any);
    mockedFindMany.mockResolvedValue([{ id: "a" }] as any);
    const res = await POST(makeReq({ targetIds: ["a"], fields }));
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBe(error);
    if (status === 200) expect(mockedSend).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ fields }) }));
    else expect(mockedSend).not.toHaveBeenCalled();
  });
});
