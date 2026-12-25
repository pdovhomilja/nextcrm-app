/**
 * "Top Accounts by Revenue" against a real Postgres: annual_revenue is a text column, so the ten largest can only be
 * chosen after the values are read. DB-backed: CI runs it in the integration job.
 *
 * Fixture: one user (role user) owns the accounts; each test has a month of 2004 of its own.
 */
import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getReportScope } from "@/lib/authz/scopes/report-scope";
import { getTopAccountsByRevenue } from "@/actions/reports/accounts";
import { parseSearchParamsToFilters } from "@/actions/reports/types";

const tag = randomUUID().slice(0, 8);
const U = randomUUID();
const OTHER = randomUUID();

type Account = { name: string; annual_revenue: string | null; createdBy?: string; deletedAt?: Date; createdAt?: Date };

const add = (month: string, accounts: Account[]) =>
  prismadb.crm_Accounts.createMany({
    data: accounts.map((a) => ({ v: 0, createdBy: U, createdAt: new Date(`2004-${month}-15T12:00:00.000Z`), ...a })),
  });
const top = (month: string, user = { id: U, role: "user" as const }) =>
  getTopAccountsByRevenue(
    parseSearchParamsToFilters(new URLSearchParams(`from=2004-${month}-01&to=2004-${month}-28`)),
    getReportScope(user),
  );

beforeAll(async () => {
  await prismadb.users.createMany({
    data: [U, OTHER].map((id, i) => ({ id, email: `top${i}-${tag}@reports.test`, name: `top${i}-${tag}`, role: "user" as const, userStatus: "ACTIVE" as const })),
  });
});

afterAll(async () => {
  await prismadb.crm_Accounts.deleteMany({ where: { createdBy: { in: [U, OTHER] } } });
  await prismadb.users.deleteMany({ where: { id: { in: [U, OTHER] } } });
  await prismadb.$disconnect();
});

it("reads each amount as it was typed", async () => {
  await add("01", [
    { name: "plain", annual_revenue: "50000" },
    { name: "dots", annual_revenue: "1.200.000" },
    { name: "commas", annual_revenue: "3,400,000" },
    { name: "spaces", annual_revenue: "2 500 000" },
    { name: "decimals", annual_revenue: "1.250.000,75" },
    { name: "zero", annual_revenue: "0" },
  ]);
  expect(await top("01")).toEqual({
    rows: [
      { name: "commas", Number: 3400000 },
      { name: "spaces", Number: 2500000 },
      { name: "decimals", Number: 1250000.75 },
      { name: "dots", Number: 1200000 },
      { name: "plain", Number: 50000 },
      { name: "zero", Number: 0 },
    ],
    unclear: 0,
  });
});

it("lists the largest account although its text sorts below ten others", async () => {
  await add("02", [
    ...Array.from({ length: 10 }, (_, i) => ({ name: `nine-${9 - i}`, annual_revenue: "900000" })),
    { name: "largest", annual_revenue: "12000000" },
  ]);
  const { rows, unclear } = await top("02");
  expect(rows).toEqual([
    { name: "largest", Number: 12000000 },
    ...Array.from({ length: 9 }, (_, i) => ({ name: `nine-${i}`, Number: 900000 })), // equal amounts: by name
  ]);
  expect(unclear).toBe(0);
});

it("leaves out what is not one clear number and counts it, but not an empty field", async () => {
  await add("03", [
    ...["900,000", "900.000", "1M", "1-5M", "$2M", "1.0000.000", "9".repeat(400)].map((annual_revenue, i) => ({ name: `unclear-${i}`, annual_revenue })),
    ...["", "  ", null].map((annual_revenue, i) => ({ name: `empty-${i}`, annual_revenue })),
    { name: "clear", annual_revenue: "50000" },
  ]);
  expect(await top("03")).toEqual({ rows: [{ name: "clear", Number: 50000 }], unclear: 7 });
});

it("neither lists nor counts deleted accounts, other periods and accounts the user may not see", async () => {
  const both = (name: string, rest: Partial<Account>): Account[] => [
    { name, annual_revenue: "7000000", ...rest },
    { name: `${name}-unclear`, annual_revenue: "1M", ...rest },
  ];
  await add("04", [
    ...both("own", {}),
    ...both("deleted", { deletedAt: new Date("2004-05-01") }),
    ...both("before", { createdAt: new Date("2004-03-31T12:00:00.000Z") }),
    ...both("after", { createdAt: new Date("2004-04-29T12:00:00.000Z") }),
    ...both("foreign", { createdBy: OTHER }),
  ]);
  expect(await top("04")).toEqual({ rows: [{ name: "own", Number: 7000000 }], unclear: 1 });
  expect(await top("04", { id: OTHER, role: "user" })).toEqual({ rows: [{ name: "foreign", Number: 7000000 }], unclear: 1 });
});
