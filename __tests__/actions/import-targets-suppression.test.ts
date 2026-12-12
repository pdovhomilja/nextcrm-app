jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
// importTargets now resolves the caller via requireAuthenticated; auth behavior
// is out of this suite's scope, so pass it through.
jest.mock("@/lib/authz", () => ({
  requireAuthenticated: jest.fn(),
  AuthenticationError: class AuthenticationError extends Error {},
}));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    crm_Targets: { createMany: jest.fn(), findMany: jest.fn() },
  },
}));

import { prismadb } from "@/lib/prisma";
import { getSession } from "@/lib/auth-server";
import { requireAuthenticated } from "@/lib/authz";
import { importTargets } from "@/actions/crm/targets/import-targets";

describe("importTargets suppression inheritance", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getSession as jest.Mock).mockResolvedValue({ user: { id: "u1" } });
    (requireAuthenticated as jest.Mock).mockResolvedValue({ id: "u1", role: "admin" });
    (prismadb.crm_Targets.createMany as jest.Mock).mockResolvedValue({ count: 2 });
  });

  const makeFormData = (csv: string) => {
    const fd = new FormData();
    fd.append("file", new File([csv], "targets.csv", { type: "text/csv" }));
    return fd;
  };

  it("re-imported suppressed email is created with do_not_email=true", async () => {
    (prismadb.crm_Targets.findMany as jest.Mock).mockResolvedValue([
      { email: "optedout@acme.com" },
    ]);

    await importTargets(
      makeFormData("email,last_name\noptedout@acme.com,Doe\nfresh@acme.com,Roe")
    );

    const rows = (prismadb.crm_Targets.createMany as jest.Mock).mock.calls[0][0].data;
    const optedOut = rows.find((r: any) => r.email === "optedout@acme.com");
    const fresh = rows.find((r: any) => r.email === "fresh@acme.com");
    expect(optedOut.do_not_email).toBe(true);
    expect(optedOut.do_not_email_at).toEqual(expect.any(Date));
    expect(fresh.do_not_email).toBeUndefined();
  });

  it("matches suppression case-insensitively", async () => {
    (prismadb.crm_Targets.findMany as jest.Mock).mockResolvedValue([
      { email: "jane@acme.com" },
    ]);

    await importTargets(
      makeFormData("email,last_name\nJane@Acme.COM,Doe\nfresh@acme.com,Roe")
    );

    expect(prismadb.crm_Targets.findMany).toHaveBeenCalledWith({
      where: {
        do_not_email: true,
        email: { in: ["Jane@Acme.COM", "fresh@acme.com"], mode: "insensitive" },
      },
      select: { email: true },
    });

    const rows = (prismadb.crm_Targets.createMany as jest.Mock).mock.calls[0][0].data;
    const suppressed = rows.find((r: any) => r.email === "Jane@Acme.COM");
    const fresh = rows.find((r: any) => r.email === "fresh@acme.com");
    expect(suppressed.do_not_email).toBe(true);
    expect(suppressed.do_not_email_at).toEqual(expect.any(Date));
    expect(fresh.do_not_email).toBeUndefined();
  });

  it("deduplicates lookup emails without dropping imported rows", async () => {
    (prismadb.crm_Targets.findMany as jest.Mock).mockResolvedValue([
      { email: "optedout@acme.com" },
    ]);

    const result = await importTargets(
      makeFormData("email,last_name\noptedout@acme.com,Doe\noptedout@acme.com,Roe\nfresh@acme.com,Smith\n,Jones")
    );

    expect(prismadb.crm_Targets.findMany).toHaveBeenCalledWith({
      where: {
        do_not_email: true,
        email: { in: ["optedout@acme.com", "fresh@acme.com"], mode: "insensitive" },
      },
      select: { email: true },
    });
    const rows = (prismadb.crm_Targets.createMany as jest.Mock).mock.calls[0][0].data;
    expect(rows).toHaveLength(4);
    expect(rows[0].do_not_email).toBe(true);
    expect(rows[1].do_not_email).toBe(true);
    expect(rows[2].do_not_email).toBeUndefined();
    expect(rows[3].do_not_email).toBeUndefined();
    expect(result).toEqual({ imported: 4, skipped: 0, errors: [] });
  });

  it("skips the suppression lookup when no rows have emails", async () => {
    await importTargets(makeFormData("last_name\nDoe"));
    expect(prismadb.crm_Targets.findMany).not.toHaveBeenCalled();
  });
});
