import { normalizeAmount } from "@/lib/amount";

describe("normalizeAmount", () => {
  it.each([
    // plain, as the forms fill it in and the CSV template writes it
    ["99", "99"], ["99.00", "99.00"], ["0", "0"], [".5", ".5"], ["1250.5", "1250.5"], ["-5.25", "-5.25"], [" 10 ", "10"],
    // decimal comma
    ["12,50", "12.50"], ["1250,00", "1250.00"], ["0,125", "0.125"], ["12,5", "12.5"],
    // thousands separators
    ["1,250.00", "1250.00"], ["1.250,00", "1250.00"], ["1 250,00", "1250.00"], ["1\u00a0250,00", "1250.00"],
    ["1\u202f250,00", "1250.00"], ["1 250", "1250"], ["1'250.00", "1250.00"], ["1’250.00", "1250.00"],
    ["1,250,000", "1250000"], ["1.250.000", "1250000"], ["1,250,000.75", "1250000.75"], ["1.250.000,75", "1250000.75"],
    ["1 250 000,75", "1250000.75"], ["-1.250,00", "-1250.00"], ["12,345.678", "12345.678"],
    // one zero in front or four digits: only a decimal sign fits
    ["0.125", "0.125"], ["1250.125", "1250.125"], ["1250,125", "1250.125"],
    // a rate with its sign
    ["21%", "21"], ["5,5 %", "5.5"],
    ["", ""], ["  ", ""],
  ])("reads %j as %j", (text, amount) => {
    expect(normalizeAmount(text)).toBe(amount);
  });

  it.each(["1,250", "1.250", "-12.500", "125,000"])("refuses %j: it can be read two ways", (text) => {
    expect(normalizeAmount(text)).toBeNull();
  });

  it.each(["1.250 000", "1,250 000", "12,5 000", "1.250'000"])("refuses %j: thousands do not follow a decimal sign", (text) => {
    expect(normalizeAmount(text)).toBeNull();
  });

  it("stays fast on a long run of spaces", () => {
    const start = performance.now();
    expect(normalizeAmount("1" + " ".repeat(50_000) + "x")).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
  });

  it.each(["abc", "12abc", "99 USD", "$99", "1,25,000", "1,250.000.000", "1.25,00.5", "12 50", "1 2500", "--5", "-", ",", "%", "1e5", "Infinity", "٣"])(
    "refuses %j: not a number", (text) => {
      expect(normalizeAmount(text)).toBeNull();
    });
});
