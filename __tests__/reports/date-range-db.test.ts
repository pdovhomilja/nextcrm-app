/**
 * A custom report range covers whole days: `to` includes everything created on that day.
 * The URL carries calendar days, read as UTC days. DB-backed: CI runs it in the integration job.
 *
 * Fixture: one user (role user) with three contacts in 2003, so his scoped counts are exact:
 * the evening of the last day is in, the next day and the day before the first are out.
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

beforeAll(async () => {
  await prismadb.users.create({ data: { id: U, email: `dr-${tag}@reports.test`, name: `dr-${tag}`, role: "user", userStatus: "ACTIVE" } });
  await prismadb.crm_Contacts.createMany({
    data: [
      contact("2003-03-09T23:59:59.000Z"),
      contact("2003-03-10T00:00:00.000Z"),
      contact("2003-03-31T20:30:00.000Z"),
      contact("2003-04-01T00:00:00.000Z"),
    ],
  });
});

afterAll(async () => {
  await prismadb.crm_Contacts.deleteMany({ where: { createdBy: U } });
  await prismadb.users.delete({ where: { id: U } });
  await prismadb.$disconnect();
});

it("counts the first and the whole last day of a custom range", async () => {
  const filters = parseSearchParamsToFilters(new URLSearchParams("from=2003-03-10&to=2003-03-31"));
  expect(await getNewContacts(filters, user())).toEqual([{ name: "2003-03", Number: 2 }]);
});

it("counts a one-day range", async () => {
  const filters = parseSearchParamsToFilters(new URLSearchParams("from=2003-03-31&to=2003-03-31"));
  expect(await getNewContacts(filters, user())).toEqual([{ name: "2003-03", Number: 1 }]);
});
