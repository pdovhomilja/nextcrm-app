/**
 * A custom report range covers whole days in the app's time zone (APP_TIME_ZONE, Europe/Prague), the first and the
 * last day included, in winter and in summer time; months are counted in that zone too. DB-backed: CI runs it in the
 * integration job (on a UTC server, so the server's own zone plays no part).
 *
 * Fixture: one user (role user) with contacts half an hour either side of local midnight, one edge per season
 * (a shifted window would keep the count if both edges were in one range).
 */
import { randomUUID } from "crypto";
import { prismadb } from "@/lib/prisma";
import { getReportScope } from "@/lib/authz/scopes/report-scope";
import { getNewContacts } from "@/actions/reports/leads";
import { parseSearchParamsToFilters } from "@/actions/reports/types";

const tag = randomUUID().slice(0, 8);
const U = randomUUID();
const user = () => getReportScope({ id: U, role: "user" });
const contact = (created_on: string) => ({ id: randomUUID(), last_name: `dr-${tag}`, createdBy: U, created_on: new Date(created_on) });
const report = (query: string) => getNewContacts(parseSearchParamsToFilters(new URLSearchParams(query)), user());

beforeAll(async () => {
  await prismadb.users.create({ data: { id: U, email: `dr-${tag}@reports.test`, name: `dr-${tag}`, role: "user", userStatus: "ACTIVE" } });
  await prismadb.crm_Contacts.createMany({
    data: [
      // Winter (UTC+1), start of 10 Dec: 23:30 on 9 Dec (out) and 00:30 on 10 Dec (in), Prague time.
      contact("2003-12-09T22:30:00.000Z"),
      contact("2003-12-09T23:30:00.000Z"),
      // Summer (UTC+2), end of 20 Jul: 23:30 on 20 Jul (in) and 00:30 on 21 Jul (out), Prague time.
      contact("2003-07-20T21:30:00.000Z"),
      contact("2003-07-20T22:30:00.000Z"),
      // 00:30 on 1 Nov 2003 in Prague is still October in UTC.
      contact("2003-10-31T23:30:00.000Z"),
    ],
  });
});

afterAll(async () => {
  await prismadb.crm_Contacts.deleteMany({ where: { createdBy: U } });
  await prismadb.users.delete({ where: { id: U } });
  await prismadb.$disconnect();
});

it("starts 10 to 20 December at midnight Prague time (winter)", async () => {
  expect(await report("from=2003-12-10&to=2003-12-20")).toEqual([{ name: "2003-12", Number: 1 }]);
});

it("ends 10 to 20 July at midnight Prague time (summer)", async () => {
  expect(await report("from=2003-07-10&to=2003-07-20")).toEqual([{ name: "2003-07", Number: 1 }]);
});

it("counts a record in the month it was made in Prague", async () => {
  expect(await report("from=2003-11-01&to=2003-11-01")).toEqual([{ name: "2003-11", Number: 1 }]);
});
