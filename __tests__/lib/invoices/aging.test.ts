import { summarizeInvoiceAging } from "@/lib/invoices/aging";

it("ages the remaining balance by calendar day, adds exact cents and keeps currencies separate", () => {
  const invoices = [
    { currency: "EUR", day: "2026-04-01T01:00:00Z", balance: "50.25" },
    { currency: "EUR", day: "2026-03-31", balance: "0.10" },
    { currency: "EUR", day: "2026-03-02", balance: "0.20" },
    { currency: "EUR", day: "2026-03-01", balance: "6" },
    { currency: "EUR", day: "2026-01-30", balance: "7" },
    { currency: "EUR", day: "2025-12-31", balance: "8" },
    { currency: "EUR", day: null, balance: "9" },
    { currency: "USD", day: "2026-04-02", balance: "11" },
  ].map(({ currency, day, balance }) => ({
    currency, dueDate: day ? new Date(day) : null, balanceDue: balance,
  }));

  expect(summarizeInvoiceAging(invoices, new Date("2026-04-01T21:00:00Z"))).toEqual([
    { currency: "EUR", balances: ["50.25", "0.30", "6.00", "7.00", "8.00", "9.00"] },
    { currency: "USD", balances: ["11.00", null, null, null, null, null] },
  ]);
});
