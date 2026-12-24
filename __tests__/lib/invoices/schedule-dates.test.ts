import { addDays, afterMissedDates, appToday, missedDates, nextScheduleDate, type ScheduleFrequency } from "@/lib/invoices/schedule-dates";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (date: Date | null) => date && date.toISOString();

/** The first dates of a schedule from `from` on, one after the other as the job goes through them. */
function dates(frequency: ScheduleFrequency, start: string, count: number, from = start, end: string | null = null) {
  const rule = { frequency, startDate: day(start), endDate: end ? day(end) : null };
  const found: (string | null)[] = [];
  let next = nextScheduleDate(rule, day(from));
  while (next && found.length < count) {
    found.push(iso(next)!.replace("T00:00:00.000Z", ""));
    next = nextScheduleDate(rule, addDays(next, 1));
  }
  return found;
}

// All dates read off a calendar
describe("dates of a schedule", () => {
  it("monthly on the 31st: the last day of a shorter month, and the 31st again after it", () => {
    expect(dates("MONTHLY", "2027-01-31", 7)).toEqual([
      "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30", "2027-07-31",
    ]);
  });

  it("monthly on the 30th and the 29th, over a leap year", () => {
    expect(dates("MONTHLY", "2027-12-30", 4)).toEqual(["2027-12-30", "2028-01-30", "2028-02-29", "2028-03-30"]);
    expect(dates("MONTHLY", "2028-01-29", 3)).toEqual(["2028-01-29", "2028-02-29", "2028-03-29"]);
    expect(dates("MONTHLY", "2027-01-29", 3)).toEqual(["2027-01-29", "2027-02-28", "2027-03-29"]);
  });

  it("quarterly from 30 November and from 31 January", () => {
    expect(dates("QUARTERLY", "2026-11-30", 6)).toEqual([
      "2026-11-30", "2027-02-28", "2027-05-30", "2027-08-30", "2027-11-30", "2028-02-29",
    ]);
    expect(dates("QUARTERLY", "2027-01-31", 4)).toEqual(["2027-01-31", "2027-04-30", "2027-07-31", "2027-10-31"]);
  });

  it("yearly from 29 February: 28 February, and the 29th in the next leap year", () => {
    expect(dates("YEARLY", "2024-02-29", 5)).toEqual([
      "2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29",
    ]);
  });

  it("weekly on the same weekday, over both clock changes and the new year", () => {
    // Thursdays. Prague changes its clocks on 28 March and on 31 October 2027
    expect(dates("WEEKLY", "2027-03-18", 3)).toEqual(["2027-03-18", "2027-03-25", "2027-04-01"]);
    expect(dates("WEEKLY", "2027-10-28", 2)).toEqual(["2027-10-28", "2027-11-04"]);
    expect(dates("WEEKLY", "2026-12-24", 3)).toEqual(["2026-12-24", "2026-12-31", "2027-01-07"]);
  });

  it("goes on from the start date after a gap, without moving to the shorter day", () => {
    expect(dates("MONTHLY", "2026-01-31", 2, "2027-02-10")).toEqual(["2027-02-28", "2027-03-31"]);
    expect(dates("MONTHLY", "2026-01-31", 1, "2027-02-28")).toEqual(["2027-02-28"]);
    expect(dates("MONTHLY", "2026-01-31", 1, "2027-03-01")).toEqual(["2027-03-31"]);
  });

  it("never comes before the start date", () => {
    expect(dates("WEEKLY", "2027-06-01", 1, "2027-01-01")).toEqual(["2027-06-01"]);
  });

  it("includes the end date, and stops after it", () => {
    expect(dates("MONTHLY", "2027-01-31", 9, "2027-01-31", "2027-03-31")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(dates("MONTHLY", "2027-01-31", 9, "2027-01-31", "2027-03-30")).toEqual(["2027-01-31", "2027-02-28"]);
    expect(dates("MONTHLY", "2027-01-31", 9, "2027-04-01", "2027-03-31")).toEqual([]);
  });
});

describe("missed dates", () => {
  const missed = (frequency: ScheduleFrequency, start: string, next: string, today: string, end: string | null = null) =>
    missedDates({ frequency, startDate: day(start), endDate: end ? day(end) : null }, day(next), day(today)).map((date) => date.toISOString().slice(0, 10));

  it("are the ones before today, from the date it waits at", () => {
    expect(missed("MONTHLY", "2026-08-31", "2026-11-30", "2027-02-10")).toEqual(["2026-11-30", "2026-12-31", "2027-01-31"]);
    expect(missed("WEEKLY", "2027-01-04", "2027-01-11", "2027-01-18")).toEqual(["2027-01-11"]); // today still gets its invoice
    expect(missed("WEEKLY", "2027-01-04", "2027-01-11", "2027-01-19")).toEqual(["2027-01-11", "2027-01-18"]);
  });

  it("are none while the next date is today or later", () => {
    expect(missed("WEEKLY", "2027-01-04", "2027-01-11", "2027-01-11")).toEqual([]);
    expect(missed("WEEKLY", "2027-01-04", "2027-01-11", "2027-01-05")).toEqual([]);
  });

  it("stop at the end date", () => {
    expect(missed("WEEKLY", "2027-01-04", "2027-01-04", "2027-03-01", "2027-01-18")).toEqual(["2027-01-04", "2027-01-11", "2027-01-18"]);
    expect(missed("WEEKLY", "2027-01-04", "2027-01-11", "2027-03-01", "2027-01-10")).toEqual([]);
  });

  it("skipping goes on from today, or from the next date if that is later", () => {
    expect(iso(afterMissedDates(day("2027-01-11"), day("2027-02-10")))).toBe(iso(day("2027-02-10")));
    expect(iso(afterMissedDates(day("2027-02-28"), day("2027-02-10")))).toBe(iso(day("2027-02-28")));
  });
});

it.each([
  // Winter: midnight in Prague is 23:00 UTC
  ["2027-01-30T22:59:00Z", "2027-01-30"],
  ["2027-01-30T23:00:00Z", "2027-01-31"],
  // Summer: 22:00 UTC. The clocks change on 28 March at 01:00 UTC
  ["2027-03-27T23:00:00Z", "2027-03-28"],
  ["2027-03-28T21:59:00Z", "2027-03-28"],
  ["2027-03-28T22:00:00Z", "2027-03-29"],
])("the day in Prague at %s is %s", (now, today) => {
  expect(iso(appToday(new Date(now)))).toBe(`${today}T00:00:00.000Z`);
});
