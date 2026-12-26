/**
 * Payments a plugin records on an invoice through its data API, on a real Postgres, with only the session and the
 * plugin registry replaced. DB-backed: CI runs it in the integration job.
 */
const session = { id: "" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
const mockPlugins: { definition: PluginDefinition; messages: object }[] = [];
jest.mock("@/lib/plugins/registry", () => ({
  getRegistry: () => mockPlugins, findPlugin: (id: string) => mockPlugins.find((p) => p.definition.id === id),
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getLocale: jest.fn(async () => "en") }));
jest.mock("@/actions/get-user", () => ({ getUser: jest.fn(async () => ({ ...session, role: "admin" })) }));

import { randomUUID } from "node:crypto";
import { definePlugin, PERMISSIONS, type PluginDefinition, type InvoicePaymentInput, type PaymentRefusal } from "@nextcrm/plugin-sdk";
import { addPayment } from "@/actions/invoices/add-payment";
import { deletePayment } from "@/actions/invoices/delete-payment";
import { runPluginInvoiceActionAction, runPluginPageActionAction } from "@/app/[locale]/(routes)/p/_actions/page-actions";
import { getInvoiceById } from "@/app/[locale]/(routes)/invoices/data/get-invoices";
import { createDataApi } from "@/lib/plugins/data-api";
import { invalidatePluginCache } from "@/lib/plugins/state";
import { prismadb } from "@/lib/prisma";

const TAG = `plugin-payments-${randomUUID()}`;
// Set here: an undefined id in the cleanup would delete the rows of everyone
const accountId = randomUUID();
const userId = randomUUID();
const GATEWAY = `gateway-${randomUUID().slice(0, 8)}`;
const { invoices } = createDataApi(GATEWAY, ["invoices:read", "payments:create"]);

beforeAll(async () => {
  session.id = userId;
  await prismadb.users.create({ data: { id: userId, email: `${TAG}@example.com`, role: "admin" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: TAG } });
  await prismadb.currency.createMany({ data: [{ code: "EUR", name: "Euro", symbol: "€" }, { code: "CZK", name: "Czech koruna", symbol: "Kč" }], skipDuplicates: true });
});

afterAll(async () => {
  await prismadb.invoice_Payments.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoice_Activity.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: userId } });
  await prismadb.$disconnect();
});

/** An invoice of 1000 EUR, issued unless told otherwise */
const newInvoice = async (data: object = {}) =>
  (await prismadb.invoices.create({
    data: { createdBy: userId, accountId, currency: "EUR", grandTotal: 1000, balanceDue: 1000, status: "ISSUED", ...data },
  })).id;

const paid = (invoiceId: string, more: Partial<InvoicePaymentInput> = {}): InvoicePaymentInput => ({
  invoiceId, externalId: `pay_${randomUUID()}`, amount: "1000.00", currency: "EUR", paidAt: new Date("2026-12-20T10:00:00Z"), method: "Card", ...more,
});

const payByHand = (invoiceId: string, amount: number) => addPayment({ invoiceId, amount, paidAt: new Date(), method: "Cash" });

const refused = (input: InvoicePaymentInput, code: PaymentRefusal) =>
  expect(invoices.recordPayment(input)).rejects.toMatchObject({ name: "PaymentRefusedError", code });

/** Until another connection waits for the one with this pid */
async function untilBlockedBy(pid: number) {
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 10))) {
    const [{ waiting }] = await prismadb.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
    if (waiting > 0) return;
  }
  throw new Error("The second payment should wait for the first");
}

/** What is stored: the payments that count, and what the invoice says about them */
async function stored(id: string) {
  const invoice = await prismadb.invoices.findUniqueOrThrow({
    where: { id }, include: { payments: { where: { deletedAt: null } }, activity: { orderBy: { createdAt: "asc" } } },
  });
  return {
    payments: invoice.payments.map((p) => Number(p.amount)).sort((a, b) => a - b),
    paid: Number(invoice.paidTotal),
    due: Number(invoice.balanceDue),
    status: invoice.status,
    logged: invoice.activity.map((a) => a.action),
  };
}

describe("a payment from a plugin", () => {
  it("pays the invoice, with the plugin as its author", async () => {
    const id = await newInvoice();
    const input = paid(id);
    const result = await invoices.recordPayment(input);
    expect(result).toEqual({ status: "recorded", paymentId: expect.any(String), overpaid: "0.00" });
    expect(await stored(id)).toEqual({ payments: [1000], paid: 1000, due: 0, status: "PAID", logged: ["PAYMENT_ADDED"] });
    expect(await prismadb.invoice_Payments.findUnique({ where: { id: result.paymentId } })).toMatchObject({
      createdBy: null, pluginId: GATEWAY, externalId: input.externalId, method: "Card", paidAt: input.paidAt,
    });
    expect(await prismadb.invoice_Activity.findFirst({ where: { invoiceId: id } })).toMatchObject({
      actorId: null, meta: { amount: "1000.00", method: "Card", pluginId: GATEWAY },
    });
  });

  it("adds up with the payments of users", async () => {
    const id = await newInvoice();
    await payByHand(id, 400);
    expect(await invoices.recordPayment(paid(id, { amount: 100.5 }))).toMatchObject({ status: "recorded", overpaid: "0.00" });
    expect(await stored(id)).toMatchObject({ payments: [100.5, 400], paid: 500.5, due: 499.5, status: "PARTIALLY_PAID" });
  });

  it("is also recorded on an invoice that is already paid, and says by how much it is overpaid", async () => {
    const id = await newInvoice();
    await payByHand(id, 1000);
    const input = paid(id, { amount: "1000" });
    expect(await invoices.recordPayment(input)).toMatchObject({ status: "recorded", overpaid: "1000.00" });
    expect(await stored(id)).toMatchObject({ payments: [1000, 1000], paid: 2000, due: 0, status: "PAID" });
    // Still told when the plugin stopped before it could alert anyone
    expect(await invoices.recordPayment(input)).toMatchObject({ status: "already_recorded", overpaid: "1000.00" });
  });

  it.each(["ISSUED", "SENT", "PARTIALLY_PAID", "OVERDUE", "PAID"] as const)("is taken by an invoice that is %s", async (status) => {
    expect(await invoices.recordPayment(paid(await newInvoice({ status })))).toMatchObject({ status: "recorded" });
  });

  it.each([
    { status: "DRAFT" }, { status: "CANCELLED" }, { status: "DISPUTED" }, { status: "REFUNDED" }, { status: "WRITTEN_OFF" },
    { type: "CREDIT_NOTE" }, { type: "CREDIT_NOTE", status: "PAID" },
  ])("is refused by %j", async (data) => {
    const id = await newInvoice(data);
    await refused(paid(id), "not_payable");
    expect(await stored(id)).toMatchObject({ payments: [], paid: 0, due: 1000, status: data.status ?? "ISSUED", logged: [] });
  });

  it("is refused in another currency, and for an invoice that does not exist", async () => {
    const id = await newInvoice();
    await refused(paid(id, { currency: "CZK" }), "wrong_currency");
    await refused(paid(randomUUID()), "not_found");
    await refused(paid("order-1234"), "not_found");
    expect(await stored(id)).toMatchObject({ payments: [], logged: [] });
  });

  it.each<[string, object]>([
    ...[0, "0.00", -5, "10.005", "abc", "", " 5", "0x10", "1_0", "1e3", "+5", ".5", NaN, Infinity, 1e21, "1000000000000", undefined, null]
      .map((amount): [string, object] => [`amount ${amount}`, { amount }]),
    ["no number", { externalId: "" }],
    ["a blank number", { externalId: "  " }],
    ["a number that is not text", { externalId: 7 }],
    ["a number of 256 characters", { externalId: "x".repeat(256) }],
    ["a control character in the number", { externalId: "pay\u0000_1" }],
    ["no method", { method: "" }],
    ["a control character in the method", { method: "Card\u0000" }],
    ["no date", { paidAt: undefined }],
    ["an invalid date", { paidAt: new Date("x") }],
    ["seconds passed as milliseconds", { paidAt: new Date(1_798_300_000) }],
    ["a date after tomorrow", { paidAt: new Date(Date.now() + 49 * 3_600_000) }],
  ])("with %s will never be accepted", async (_, bad) => {
    const id = await newInvoice();
    await refused(paid(id, bad), "invalid_input");
    expect(await stored(id)).toMatchObject({ payments: [], logged: [] });
  });

  it("can have a number of 255 characters and a date up to tomorrow", async () => {
    const more = { externalId: `${randomUUID()}${"x".repeat(219)}`, paidAt: new Date(Date.now() + 23 * 3_600_000) };
    expect(await invoices.recordPayment(paid(await newInvoice(), more))).toMatchObject({ status: "recorded" });
  });

  it("is refused for good when the paid total would no longer fit in the database", async () => {
    const id = await newInvoice();
    await invoices.recordPayment(paid(id, { amount: "999999999999.99" }));
    await refused(paid(id, { amount: "0.01" }), "invalid_input");
    expect(await stored(id)).toMatchObject({ payments: [999999999999.99], logged: ["PAYMENT_ADDED"] });
  });
});

describe("credit notes", () => {
  const credit = (originalInvoiceId: string, grandTotal: number, more: object = {}) =>
    newInvoice({ type: "CREDIT_NOTE", originalInvoiceId, grandTotal, balanceDue: grandTotal, ...more });
  const owed = async (id: string) => (await invoices.get(id))?.amountOwed;

  it("come off what is owed, and the balance stays as it is stored", async () => {
    const id = await newInvoice();
    expect(await owed(id)).toBe("1000.00");
    await credit(id, 200);
    await credit(id, 50.5, { status: "PAID", balanceDue: 0 });
    expect(await invoices.get(id)).toMatchObject({ amountOwed: "749.50", balanceDue: "1000.00" });
    expect((await invoices.find({ where: { id } })).map((i) => i.amountOwed)).toEqual(["749.50"]);
    expect(await invoices.get(id)).not.toHaveProperty("creditNotes");
  });

  it("make a payment of the full total an overpayment", async () => {
    const id = await newInvoice();
    await credit(id, 200);
    const input = paid(id);
    expect(await invoices.recordPayment(input)).toMatchObject({ status: "recorded", overpaid: "200.00" });
    expect(await invoices.recordPayment(input)).toMatchObject({ status: "already_recorded", overpaid: "200.00" });
    expect(await owed(id)).toBeNull();
  });

  it("leave nothing to pay when they cover the total", async () => {
    const id = await newInvoice();
    await credit(id, 1000);
    expect(await owed(id)).toBeNull();
    expect(await invoices.recordPayment(paid(id, { amount: 10 }))).toMatchObject({ status: "recorded", overpaid: "10.00" });
  });

  it("do not count as a draft or cancelled", async () => {
    const id = await newInvoice();
    await credit(id, 200, { status: "DRAFT" });
    await credit(id, 300, { status: "CANCELLED", currency: "CZK" });
    expect(await owed(id)).toBe("1000.00");
    expect(await invoices.recordPayment(paid(id))).toMatchObject({ overpaid: "0.00" });
  });

  it("in another currency leave it open what is owed and overpaid, and the payment is still recorded", async () => {
    const id = await newInvoice();
    await credit(id, 200, { currency: "CZK" });
    expect(await owed(id)).toBeNull();
    expect(await invoices.recordPayment(paid(id))).toMatchObject({ status: "recorded", overpaid: null });
    expect(await stored(id)).toMatchObject({ payments: [1000], status: "PAID" });
  });
});

it.each([{ status: "DRAFT" }, { status: "CANCELLED" }, { status: "PAID", balanceDue: 0 }, { type: "CREDIT_NOTE" }])(
  "nothing is owed on %j", async (data) => {
    expect((await invoices.get(await newInvoice(data)))?.amountOwed).toBeNull();
  });

describe("the same payment number", () => {
  it("is recorded once", async () => {
    const id = await newInvoice();
    const input = paid(id, { amount: 300 });
    const first = await invoices.recordPayment(input);
    expect(await invoices.recordPayment({ ...input, amount: "300.00" })).toEqual({ ...first, status: "already_recorded" });
    expect(await stored(id)).toMatchObject({ payments: [300], paid: 300, logged: ["PAYMENT_ADDED"] });
  });

  it("is recorded once by ten calls at the same moment", async () => {
    const id = await newInvoice();
    const input = paid(id, { amount: 300 });
    const results = await Promise.all(Array.from({ length: 10 }, () => invoices.recordPayment(input)));
    expect(results.filter((r) => r.status === "recorded")).toHaveLength(1);
    expect(results.filter((r) => r.status === "already_recorded")).toHaveLength(9);
    expect(new Set(results.map((r) => r.paymentId)).size).toBe(1);
    expect(await stored(id)).toMatchObject({ payments: [300], paid: 300, logged: ["PAYMENT_ADDED"] });
  });

  it("is an error for another amount or another invoice", async () => {
    const [id, other] = [await newInvoice(), await newInvoice()];
    const input = paid(id, { amount: 300 });
    await invoices.recordPayment(input);
    await refused({ ...input, amount: 301 }, "external_id_used");
    await refused({ ...input, invoiceId: other }, "external_id_used");
    expect(await stored(id)).toMatchObject({ payments: [300] });
    expect(await stored(other)).toMatchObject({ payments: [], logged: [] });
  });

  it("is an error for another invoice at the same moment", async () => {
    const [id, other] = [await newInvoice(), await newInvoice()];
    const input = paid(other);
    let second: Promise<unknown> = Promise.resolve();
    await prismadb.$transaction(async (tx) => {
      const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx.invoice_Payments.create({
        data: { invoiceId: id, amount: 1000, paidAt: new Date(), pluginId: GATEWAY, externalId: input.externalId },
      });
      // Does not see the row above, which is not committed yet; only the unique key stops it
      second = refused(input, "external_id_used");
      await untilBlockedBy(pid);
    }, { timeout: 15_000 });
    await second;
    expect(await stored(other)).toMatchObject({ payments: [], status: "ISSUED", logged: [] });
  });

  it("can be used by another plugin too", async () => {
    const id = await newInvoice();
    const input = paid(id, { amount: 300 });
    await invoices.recordPayment(input);
    const another = createDataApi(`${GATEWAY}-2`, ["payments:create"]).invoices;
    expect(await another.recordPayment(input)).toMatchObject({ status: "recorded" });
    expect(await stored(id)).toMatchObject({ payments: [300, 300] });
  });
});

describe("a plugin payment deleted by an admin", () => {
  it("is taken off and does not come back when the plugin reports it again", async () => {
    const id = await newInvoice();
    const input = paid(id);
    const { paymentId } = await invoices.recordPayment(input);
    expect(await deletePayment(paymentId)).toMatchObject({ status: "ISSUED", paidTotal: 0, balanceDue: 1000 });
    expect(await invoices.recordPayment(input)).toEqual({ status: "deleted", paymentId, overpaid: "0.00" });
    expect(await stored(id)).toEqual({ payments: [], paid: 0, due: 1000, status: "ISSUED", logged: ["PAYMENT_ADDED", "PAYMENT_DELETED"] });
    expect((await getInvoiceById(id))?.payments).toEqual([]);
    expect(await deletePayment(paymentId)).toEqual({ error: "PAYMENT_GONE" });
  });

  it("does not count in the next payment", async () => {
    const id = await newInvoice();
    const { paymentId } = await invoices.recordPayment(paid(id));
    await deletePayment(paymentId);
    await payByHand(id, 200);
    expect(await stored(id)).toMatchObject({ payments: [200], paid: 200, due: 800, status: "PARTIALLY_PAID" });
  });

  it("leaves a row, a deleted payment of a user does not", async () => {
    const id = await newInvoice();
    await payByHand(id, 200);
    const byHand = await prismadb.invoice_Payments.findFirstOrThrow({ where: { invoiceId: id } });
    const { paymentId } = await invoices.recordPayment(paid(id));
    await deletePayment(byHand.id);
    await deletePayment(paymentId);
    expect(await prismadb.invoice_Payments.findMany({ where: { invoiceId: id } })).toMatchObject([{ id: paymentId, deletedAt: expect.any(Date) }]);
  });
});

describe("the database", () => {
  it.each([
    ["no author", {}],
    ["two authors", { createdBy: userId, pluginId: GATEWAY, externalId: "two" }],
    ["a plugin payment without its number", { pluginId: GATEWAY }],
    ["a number without a plugin", { createdBy: userId, externalId: "alone" }],
  ])("refuses %s", async (_, author) => {
    const invoiceId = await newInvoice();
    await expect(prismadb.invoice_Payments.create({ data: { invoiceId, amount: 1, paidAt: new Date(), ...author } })).rejects.toThrow(/invoice_payments_/);
  });
});

describe("reading invoices", () => {
  it("gives the fields a payment plugin needs and no more", async () => {
    const id = await newInvoice({ number: `${TAG}-1`, dueDate: new Date("2026-12-31"), internalNotes: "secret", iban: "CZ00" });
    const expected = {
      id, number: `${TAG}-1`, type: "INVOICE", status: "ISSUED", accountId, currency: "EUR",
      grandTotal: "1000.00", paidTotal: "0.00", balanceDue: "1000.00", amountOwed: "1000.00", dueDate: new Date("2026-12-31"),
    };
    expect(await invoices.get(id)).toEqual(expected);
    expect(await invoices.find({ where: { id: { in: [id] }, balanceDue: { gt: 0 } }, orderBy: { dueDate: "asc" } })).toEqual([expected]);
    expect(await invoices.get(randomUUID())).toBeNull();
  });

  it("does not filter or sort on the others", async () => {
    await expect(invoices.find({ where: { internalNotes: { contains: "s" } } })).rejects.toThrow("Invalid filter field: internalNotes");
    await expect(invoices.find({ where: { payments: { some: {} } } })).rejects.toThrow("Invalid filter field: payments");
    await expect(invoices.find({ orderBy: { iban: "asc" } })).rejects.toThrow("Invalid filter field: iban");
    await expect(invoices.find({ where: { amountOwed: { not: null } } })).rejects.toThrow("Invalid filter field: amountOwed");
    await expect(invoices.find({ where: { creditNotes: { some: {} } } })).rejects.toThrow("Invalid filter field: creditNotes");
  });
});

it("needs the permission of each call", async () => {
  const id = await newInvoice();
  const without = (permission: string) => createDataApi(GATEWAY, PERMISSIONS.filter((p) => p !== permission)).invoices;
  await expect(without("payments:create").recordPayment(paid(id))).rejects.toThrow("lacks permission payments:create");
  await expect(without("invoices:read").get(id)).rejects.toThrow("lacks permission invoices:read");
  await expect(without("invoices:read").find()).rejects.toThrow("lacks permission invoices:read");
  expect(await stored(id)).toMatchObject({ payments: [], logged: [] });
});

describe("an action started from the panel on the invoice", () => {
  const ran = jest.fn();
  const people = { owner: randomUUID(), other: randomUUID(), manager: randomUUID(), partner: randomUUID() };
  const run = (who: string, invoiceId: unknown, action = "createLink", input: unknown = { note: "x" }) => {
    session.id = who;
    return runPluginInvoiceActionAction(GATEWAY, action, invoiceId as string, input as Record<string, string>);
  };

  beforeAll(async () => {
    const roles = { owner: "user", other: "user", manager: "manager", partner: "partner" } as const;
    for (const [name, id] of Object.entries(people)) {
      await prismadb.users.create({ data: { id, email: `${name}-${TAG}@example.com`, role: roles[name as keyof typeof roles], userStatus: "ACTIVE" } });
    }
    mockPlugins.push({ messages: {}, definition: definePlugin({
      id: GATEWAY, name: "Gateway", version: "1.0.0", sdk: "^0.2.8", description: "", permissions: ["invoices:read"],
      extensions: (x) => x.invoiceAction({
        id: "createLink",
        handler: async (ctx, invoiceId, input) => {
          ran(ctx.actor, input, invoiceId);
          if (input.fail === "database") await prismadb.installedPlugin.create({ data: { id: GATEWAY, version: "1" } });
          if (input.fail) throw new Error(input.fail);
          return `Link for ${(await ctx.data.invoices.get(invoiceId))?.balanceDue}`;
        },
      }),
    }) });
    await prismadb.installedPlugin.create({ data: { id: GATEWAY, version: "1.0.0" } });
    invalidatePluginCache();
  });
  beforeEach(() => ran.mockClear());
  afterAll(async () => {
    session.id = userId;
    await prismadb.pluginLog.deleteMany({ where: { pluginId: GATEWAY } });
    await prismadb.installedPlugin.deleteMany({ where: { id: GATEWAY } });
    await prismadb.invoices.updateMany({ where: { accountId }, data: { createdBy: userId } });
    await prismadb.users.deleteMany({ where: { id: { in: Object.values(people) } } });
  });

  it("runs for those who may add a payment to it, as that user", async () => {
    const id = await newInvoice({ createdBy: people.owner });
    for (const who of [people.owner, people.manager]) {
      expect(await run(who, id)).toEqual({ ok: true, message: "Link for 1000.00" });
      expect(ran).toHaveBeenLastCalledWith(expect.objectContaining({ type: "user", userId: who }), { note: "x" }, id);
    }
  });

  it("gets the id as it is stored, however the browser wrote it", async () => {
    const id = await newInvoice();
    expect(await run(people.manager, id.toUpperCase())).toMatchObject({ ok: true });
    expect(ran).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), id);
  });

  it("shows what the plugin says went wrong, but nothing of a database error, which goes to the plugin log", async () => {
    const id = await newInvoice();
    expect(await run(people.manager, id, "createLink", { fail: "The gateway is closed" })).toEqual({ ok: false, error: "The gateway is closed" });
    expect(await run(people.manager, id, "createLink", { fail: "database" }))
      .toEqual({ ok: false, error: "The action failed. Try again later, or ask an admin to look in the plugin log." });
    for (const end = Date.now() + 5000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 20))) {
      if (await prismadb.pluginLog.count({ where: { pluginId: GATEWAY, message: { contains: "Unique constraint" } } })) return;
    }
    throw new Error("The plugin log should have the detail");
  });

  it("is refused when credit notes leave nothing to pay", async () => {
    const id = await newInvoice();
    await newInvoice({ type: "CREDIT_NOTE", originalInvoiceId: id });
    expect(await run(people.manager, id)).toEqual({ ok: false, error: "Forbidden" });
    expect(ran).not.toHaveBeenCalled();
  });

  it("is refused for an external partner and for a user who did not create the invoice", async () => {
    const id = await newInvoice({ createdBy: people.owner });
    // A partner who can see the customer
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { assigned_to: people.partner } });
    expect(await run(people.partner, id)).toMatchObject({ ok: false });
    expect(await run(people.other, id)).toEqual({ ok: false, error: "Forbidden" });
    await prismadb.crm_Accounts.update({ where: { id: accountId }, data: { assigned_to: null } });
    expect(ran).not.toHaveBeenCalled();
  });

  it("is refused for an invoice that takes no payment by hand, a credit note, and one that does not exist", async () => {
    for (const data of [{ status: "DRAFT" }, { status: "PAID" }, { status: "CANCELLED" }, { type: "CREDIT_NOTE" }]) {
      expect(await run(people.manager, await newInvoice(data))).toEqual({ ok: false, error: "Forbidden" });
    }
    for (const id of [randomUUID(), "x", null, { not: "x" }]) expect(await run(people.manager, id)).toEqual({ ok: false, error: "Forbidden" });
    expect(ran).not.toHaveBeenCalled();
  });

  it("is refused for an unknown action, bad input and a disabled plugin", async () => {
    const id = await newInvoice();
    expect(await run(people.manager, id, "nope")).toEqual({ ok: false, error: "Not found" });
    expect(await run(people.manager, id, "createLink", { note: 1 })).toEqual({ ok: false, error: "Invalid input" });
    await prismadb.installedPlugin.update({ where: { id: GATEWAY }, data: { status: "DISABLED" } });
    invalidatePluginCache();
    expect(await run(people.manager, id)).toEqual({ ok: false, error: "Not found" });
    await prismadb.installedPlugin.update({ where: { id: GATEWAY }, data: { status: "ENABLED" } });
    invalidatePluginCache();
    expect(ran).not.toHaveBeenCalled();
  });

  it("cannot be started as a page action, which does not check the invoice", async () => {
    session.id = people.manager;
    expect(await runPluginPageActionAction(GATEWAY, "createLink", {})).toEqual({ ok: false, error: "Not found" });
    expect(ran).not.toHaveBeenCalled();
  });
});
