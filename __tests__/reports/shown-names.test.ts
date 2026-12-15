import { withMonthNames, withNames } from "@/lib/reports/shown-names";

describe("withMonthNames", () => {
  const data = [{ name: "2026-01", Number: 3 }, { name: "2026-12", Number: 1 }];

  it("writes the month in the user's language and keeps the values", () => {
    expect(withMonthNames(data, "en")).toEqual([{ name: "Jan 2026", Number: 3 }, { name: "Dec 2026", Number: 1 }]);
    expect(withMonthNames(data, "cs").map((d) => d.name)).toEqual(["leden 2026", "prosinec 2026"]);
  });

  it("leaves the data of the query as it is, the export uses the same", () => {
    withMonthNames(data, "cs");
    expect(data[0].name).toBe("2026-01");
  });
});

describe("withNames", () => {
  it("replaces the names it knows and keeps stored names", () => {
    const data = [{ name: "Unassigned", Number: 2 }, { name: "Demo Ltd", Number: 1 }, { name: "constructor", Number: 1 }];
    expect(withNames(data, { Unassigned: "Nepřiřazeno" }).map((d) => d.name)).toEqual(["Nepřiřazeno", "Demo Ltd", "constructor"]);
  });
});
