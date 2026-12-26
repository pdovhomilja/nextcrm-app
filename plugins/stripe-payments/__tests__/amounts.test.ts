import { fromMinor, toMinor } from "../amounts";

describe("amounts in Stripe's minor unit", () => {
  it.each([
    ["1210.00", "EUR", "121000"],
    ["0.07", "EUR", "7"],
    // 1.15 * 100 and 4.35 * 100 are not whole numbers in floats
    ["1.15", "USD", "115"],
    ["4.35", "CZK", "435"],
    ["9999999999.99", "CZK", "999999999999"],
    // Charged with two decimals, although payouts are not
    ["10.45", "HUF", "1045"],
    ["800.45", "TWD", "80045"],
    // No minor unit
    ["500.00", "JPY", "500"],
    ["15000.00", "KRW", "15000"],
    // No minor unit either, but Stripe wants two zeros
    ["5.00", "ISK", "500"],
    ["5.00", "UGX", "500"],
  ])("%s %s is %s, and back", (amount, currency, minor) => {
    expect(toMinor(amount, currency)).toBe(minor);
    expect(fromMinor(Number(minor), currency)).toBe(amount);
  });

  it.each([
    ["500.50", "JPY"], ["5.10", "ISK"], ["5.01", "UGX"],
    // Three decimals: not among the currencies Stripe lists, and two would charge a tenth
    ["10.00", "KWD"], ["10.00", "BHD"], ["10.00", "TND"],
  ])("%s %s cannot be charged", (amount, currency) => expect(toMinor(amount, currency)).toBeNull());
});
