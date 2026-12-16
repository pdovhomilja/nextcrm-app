import { daysPastDue, reminderDayDue } from "@/lib/invoices/reminder-schedule";

it.each([
  ["2024-02-26T00:00:00Z", "2024-02-26T13:00:00Z", 0],
  ["2024-02-26T23:30:00Z", "2024-02-27T00:10:00Z", 1], // by the calendar, not by 24 hours
  ["2024-02-26T00:00:00Z", "2024-02-29T13:00:00Z", 3], // leap day
  ["2024-02-26T00:00:00Z", "2024-03-04T13:00:00Z", 7],
  ["2023-02-26T00:00:00Z", "2023-03-01T13:00:00Z", 3], // no leap day
  ["2023-12-31T00:00:00Z", "2024-01-07T13:00:00Z", 7],
])("due %s, seen at %s: %i days late", (due, now, days) => {
  expect(daysPastDue(new Date(due), new Date(now))).toBe(days);
});

it.each([
  // schedule, days late, last reminder sent, due now
  [[3, 7, 14], 2, null, null],
  [[3, 7, 14], 3, null, 3],
  [[3, 7, 14], 4, 3, null], // sent already
  [[3, 7, 14], 5, null, 3], // two days late, after a failed send
  [[3, 7, 14], 8, null, 7], // one mail, not the ones for 3 and 7
  [[3, 7, 14], 15, 3, 14],
  [[3, 7, 14], 20, 7, 14],
  [[3, 7, 14], 21, 7, null], // lapsed
  [[3, 7, 14], 400, null, null], // an old debt when reminders are switched on
  [[3, 30], 10, null, null],
  [[3, 7], 8, 14, null], // the schedule got shorter
  [[3, 7, 14, 30], 30, 14, 30], // the schedule got longer
  [[], 3, null, null],
])("schedule %j, %i days late, last %p: %p", (schedule, late, last, due) => {
  expect(reminderDayDue(schedule, late, last)).toBe(due);
});
