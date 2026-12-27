import { createTestContext } from "../src/testing";

it("provides in-memory data, store, logs and notifications", async () => {
  const ctx = createTestContext({ settings: { days: 90 }, data: { accounts: [{ id: "a1", company_id: "123" }] } });
  expect(ctx.settings).toEqual({ days: 90 });
  expect(await ctx.data.accounts.find({ where: { company_id: "123" } })).toEqual([{ id: "a1", company_id: "123" }]);
  const created = await ctx.data.accounts.create({ name: "N" });
  expect(await ctx.data.accounts.get(created.id as string)).toMatchObject({ name: "N" });
  await ctx.data.accounts.update("a1", { name: "X" });
  expect(await ctx.data.accounts.get("a1")).toMatchObject({ name: "X", company_id: "123" });
  await ctx.store.forRecord("account", "a1").set("until", "2027");
  expect(await ctx.store.forRecord("account", "a1").get("until")).toBe("2027");
  expect(await ctx.store.list()).toEqual([]);
  ctx.log.warn("w");
  await ctx.notify({ roles: ["manager"], subject: "s", text: "t" });
  expect(ctx.logs).toEqual([{ level: "warn", message: "w" }]);
  expect(ctx.notifications).toHaveLength(1);
  expect(ctx.t("a.b", { x: 1 })).toBe("a.b");
  await expect(ctx.http.fetch("https://x")).rejects.toThrow("No fetch mock configured");
});

it("filters with `in` and sorts with orderBy like Prisma", async () => {
  const ctx = createTestContext({ pluginId: "p", data: { orders: [
    { id: "a", accountId: "x", status: "PAID", orderDate: "2026-01-05" },
    { id: "b", accountId: "x", status: "CANCELLED", orderDate: "2026-06-01" },
    { id: "c", accountId: "x", status: "CONFIRMED", orderDate: "2026-03-10" },
  ] } });
  const rows = await ctx.data.orders.find({ where: { accountId: "x", status: { in: ["PAID", "CONFIRMED"] } }, orderBy: { orderDate: "desc" }, take: 1 });
  expect(rows.map((r) => r.id)).toEqual(["c"]);
});

it("lists external categories with their parent's ref", async () => {
  const ctx = createTestContext({ data: { productCategories: [] } });
  await ctx.data.productCategories.upsertExternal("1", { name: "Zásoby", parentRef: null });
  await ctx.data.productCategories.upsertExternal("2", { name: "Výrobky", parentRef: "1" });
  expect((await ctx.data.productCategories.findExternal()).map((c) => [c.ref, c.name, c.parentRef])).toEqual([["1", "Zásoby", null], ["2", "Výrobky", "1"]]);
});

it("matches a list ignoring case only when the filter asks for it", async () => {
  const ctx = createTestContext({ data: { users: [{ id: "u1", email: "Rep@x.example" }] } });
  const find = (email: object) => ctx.data.users.find({ where: { email } });
  expect(await find({ in: ["rep@X.example"], mode: "insensitive" })).toHaveLength(1);
  expect(await find({ in: ["rep@X.example"] })).toHaveLength(0);
});

it("records invoice payments by the rules of the host", async () => {
  const invoice = { id: "i1", type: "INVOICE", status: "ISSUED", currency: "EUR", grandTotal: "100.00", paidTotal: "0.00", balanceDue: "100.00" };
  const { invoices } = createTestContext({ data: { invoices: [invoice, { ...invoice, id: "draft", status: "DRAFT" }] } }).data;
  const payment = { invoiceId: "i1", externalId: "pay_1", amount: 60, currency: "EUR", paidAt: new Date(), method: "Card" };

  expect(await invoices.recordPayment(payment)).toMatchObject({ status: "recorded", overpaid: "0.00" });
  expect(await invoices.get("i1")).toMatchObject({ status: "PARTIALLY_PAID", paidTotal: "60.00", balanceDue: "40.00" });
  expect(await invoices.recordPayment(payment)).toMatchObject({ status: "already_recorded" });
  expect(await invoices.recordPayment({ ...payment, externalId: "pay_2" })).toMatchObject({ status: "recorded", overpaid: "20.00" });
  expect(await invoices.get("i1")).toMatchObject({ status: "PAID", paidTotal: "120.00", balanceDue: "0.00" });

  for (const [change, code] of [
    [{ invoiceId: "none" }, "not_found"], [{ currency: "CZK" }, "wrong_currency"], [{ amount: 61 }, "external_id_used"],
    [{ invoiceId: "draft", externalId: "pay_3" }, "not_payable"],
  ] as const) {
    await expect(invoices.recordPayment({ ...payment, ...change })).rejects.toMatchObject({ code });
  }
});

it("takes credit notes off what is owed, as the host does", async () => {
  const invoice = { type: "INVOICE", status: "ISSUED", currency: "EUR", grandTotal: "100.00", paidTotal: "0.00", balanceDue: "100.00" };
  const note = { ...invoice, type: "CREDIT_NOTE", grandTotal: "30.00", balanceDue: "30.00" };
  const { invoices } = createTestContext({ data: { invoices: [
    { ...invoice, id: "partly" }, { ...note, id: "n1", originalInvoiceId: "partly" }, { ...note, id: "n2", originalInvoiceId: "partly", status: "DRAFT" },
    { ...invoice, id: "fully" }, { ...note, id: "n3", originalInvoiceId: "fully", grandTotal: "100.00" },
    { ...invoice, id: "unknown" }, { ...note, id: "n4", originalInvoiceId: "unknown", currency: "CZK" },
    { ...invoice, id: "both" }, { ...note, id: "n5", originalInvoiceId: "both" },
    { ...invoice, id: "cents", grandTotal: "250.40", balanceDue: "250.40" }, { ...note, id: "n6", originalInvoiceId: "cents", grandTotal: "50.30" },
  ] } }).data;
  const pay = (invoiceId: string) => invoices.recordPayment({ invoiceId, externalId: invoiceId, amount: 100, currency: "EUR", paidAt: new Date(), method: "Card" });

  expect((await invoices.find({ where: { type: "INVOICE" } })).map((i) => i.amountOwed)).toEqual(["70.00", null, null, "70.00", "200.10"]);
  expect((await invoices.get("n1"))?.amountOwed).toBeNull();
  expect([(await pay("partly")).overpaid, (await pay("fully")).overpaid, (await pay("unknown")).overpaid]).toEqual(["30.00", "100.00", null]);

  // Payments and credit notes together decide the status
  await invoices.recordPayment({ invoiceId: "both", externalId: "both", amount: 70, currency: "EUR", paidAt: new Date(), method: "Card" });
  expect(await invoices.get("both")).toMatchObject({ status: "PAID", balanceDue: "30.00", amountOwed: null });
  // 250.40 - 200.10 is a little more than 50.30 in floats
  await invoices.recordPayment({ invoiceId: "cents", externalId: "cents", amount: "200.10", currency: "EUR", paidAt: new Date(), method: "Card" });
  expect(await invoices.get("cents")).toMatchObject({ status: "PAID", amountOwed: null });
  await expect(invoices.recordPayment({ invoiceId: "partly", externalId: "x", amount: "0x10", currency: "EUR", paidAt: new Date(), method: "Card" }))
    .rejects.toMatchObject({ code: "invalid_input" });
});
