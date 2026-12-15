import { isPastDue, startOfUtcDay } from "@/lib/invoices/overdue";

it.each([
  // due, now, late
  ["2026-03-19T00:00:00Z", "2026-03-19T12:00:00Z", false], // due today
  ["2026-03-19T23:30:00Z", "2026-03-19T23:59:59Z", false],
  ["2026-03-19T00:00:00Z", "2026-03-20T00:00:00Z", true], // the day after, from its first second
  ["2026-03-19T23:30:00Z", "2026-03-20T00:00:00Z", true],
  ["2026-04-30T09:00:00Z", "2026-05-01T08:00:00Z", true], // month end, earlier in the day than the due time
  ["2028-02-29T00:00:00Z", "2028-02-29T12:00:00Z", false], // leap day
  ["2028-02-28T00:00:00Z", "2028-02-29T12:00:00Z", true],
  ["2026-12-31T00:00:00Z", "2027-01-01T12:00:00Z", true],
])("due %s, seen at %s: %s", (due, now, late) => {
  expect(isPastDue(due, new Date(now))).toBe(late);
});

it("takes the UTC day, whatever the time zone of the server", () => {
  expect(startOfUtcDay(new Date("2026-03-01T00:30:00Z")).toISOString()).toBe("2026-03-01T00:00:00.000Z");
  expect(startOfUtcDay(new Date("2026-03-01T23:30:00Z")).toISOString()).toBe("2026-03-01T00:00:00.000Z");
});
