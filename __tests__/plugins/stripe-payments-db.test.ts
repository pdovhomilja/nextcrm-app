/**
 * The Stripe plugin in the app, on a real Postgres: the lock, the store, the key and the payments are the real ones. Only
 * the session, Stripe and the mail are replaced. DB-backed: CI runs it in the integration job.
 */
const session = { id: "" };
jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: session })) }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("next-intl/server", () => ({ getLocale: jest.fn(async () => "en") }));
jest.mock("@/lib/plugins/notify", () => ({ sendPluginNotification: jest.fn() }));
let mockStripe: FakeStripe;
jest.mock("@/lib/plugins/http", () => ({ createHttp: () => ({ fetch: (url: string, init: RequestInit) => mockStripe.fetch(url, init) }) }));

import { randomUUID } from "node:crypto";
import { runPluginInvoiceActionAction } from "@/app/[locale]/(routes)/p/_actions/page-actions";
import { runIfEnabled } from "@/lib/plugins/inngest";
import { sendPluginNotification } from "@/lib/plugins/notify";
import { uninstallPlugin } from "@/lib/plugins/lifecycle";
import { findPlugin } from "@/lib/plugins/registry";
import { encryptSecrets } from "@/lib/plugins/settings";
import { invalidatePluginCache } from "@/lib/plugins/state";
import { prismadb } from "@/lib/prisma";
import { FakeStripe, testKey } from "@/plugins/stripe-payments/__tests__/fake-stripe";

const PLUGIN = "stripe-payments";
const plugin = findPlugin(PLUGIN)!;
// Set here: an undefined id in the cleanup would delete the rows of everyone
const accountId = randomUUID();
const userId = randomUUID();
const key = testKey();
let installed = false;

beforeAll(async () => {
  if (await prismadb.installedPlugin.findUnique({ where: { id: PLUGIN } })) throw new Error("The plugin is installed in this database. Use an empty one: this suite deletes its data.");
  session.id = userId;
  await prismadb.users.create({ data: { id: userId, email: `${userId}@example.com`, role: "admin" } });
  await prismadb.crm_Accounts.create({ data: { id: accountId, v: 0, name: accountId } });
  await prismadb.currency.createMany({ data: [{ code: "EUR", name: "Euro", symbol: "€" }], skipDuplicates: true });
  await prismadb.installedPlugin.create({
    data: { id: PLUGIN, version: plugin.definition.version, status: "ENABLED", settings: { enabled: true }, secrets: encryptSecrets({ apiKey: key }), installedBy: userId },
  });
  installed = true;
  invalidatePluginCache();
});

beforeEach(async () => {
  mockStripe = new FakeStripe(key);
  jest.mocked(sendPluginNotification).mockClear();
  await prismadb.pluginData.deleteMany({ where: { pluginId: PLUGIN } });
});

afterAll(async () => {
  if (installed) {
    await prismadb.pluginData.deleteMany({ where: { pluginId: PLUGIN } });
    await prismadb.pluginLog.deleteMany({ where: { pluginId: PLUGIN } });
    await prismadb.installedPlugin.deleteMany({ where: { id: PLUGIN } });
  }
  await prismadb.invoice_Payments.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoice_Activity.deleteMany({ where: { invoice: { accountId } } });
  await prismadb.invoices.deleteMany({ where: { accountId } });
  await prismadb.crm_Accounts.deleteMany({ where: { id: accountId } });
  await prismadb.users.deleteMany({ where: { id: userId } });
  await prismadb.$disconnect();
});

const newInvoice = async (data: object = {}) =>
  (await prismadb.invoices.create({
    data: { createdBy: userId, accountId, number: `SP-${randomUUID()}`, currency: "EUR", grandTotal: 1210, balanceDue: 1210, status: "SENT", ...data },
  })).id;
const click = (invoiceId: string) => runPluginInvoiceActionAction(PLUGIN, "create-link", invoiceId, {});
const check = () => runIfEnabled(plugin, (ctx) => plugin.definition.extensions.crons[0].handler(ctx));
const payments = (invoiceId: string) => prismadb.invoice_Payments.findMany({ where: { invoiceId } });

it("ten clicks at once create one link", async () => {
  const invoiceId = await newInvoice();
  const answers = await Promise.all(Array.from({ length: 10 }, () => click(invoiceId)));
  expect(answers.filter((a) => a.message === "Payment link created")).toHaveLength(1);
  expect(mockStripe.links).toHaveLength(1);
});

it("asks for the total less the credit notes, and the payment lands on the invoice", async () => {
  const invoiceId = await newInvoice();
  await newInvoice({ type: "CREDIT_NOTE", grandTotal: 210.55, originalInvoiceId: invoiceId, status: "ISSUED" });
  expect(await click(invoiceId)).toEqual({ ok: true, message: "Payment link created" });
  const paid = mockStripe.pay();
  await Promise.all([check(), check(), check()]);
  await check();
  const [payment, ...more] = await payments(invoiceId);
  expect(more).toEqual([]);
  expect(payment).toMatchObject({ pluginId: PLUGIN, externalId: paid.payment_intent, method: "Card", createdBy: null });
  expect(Number(payment.amount)).toBe(999.45);
  expect(sendPluginNotification).not.toHaveBeenCalled();
});

it("a payment for an invoice that was cancelled in the meantime is reported, not recorded", async () => {
  const invoiceId = await newInvoice();
  await click(invoiceId);
  mockStripe.pay();
  await prismadb.invoices.update({ where: { id: invoiceId }, data: { status: "CANCELLED" } });
  await check();
  await check();
  expect(await payments(invoiceId)).toEqual([]);
  expect(sendPluginNotification).toHaveBeenCalledTimes(1);
  expect(sendPluginNotification).toHaveBeenCalledWith(PLUGIN, expect.objectContaining({ roles: ["admin"], text: expect.stringContaining("the invoice takes no payment") }));
});

it("paid by card and by bank transfer: both are recorded, and an admin is told once", async () => {
  const invoiceId = await newInvoice();
  await click(invoiceId);
  mockStripe.pay();
  await prismadb.invoice_Payments.create({ data: { invoiceId, amount: 1210, method: "Bank Transfer", paidAt: new Date(), createdBy: userId } });
  await prismadb.invoices.update({ where: { id: invoiceId }, data: { status: "PAID", paidTotal: 1210, balanceDue: 0 } });
  await check();
  await check();
  expect(await payments(invoiceId)).toHaveLength(2);
  expect(sendPluginNotification).toHaveBeenCalledTimes(1);
  expect(sendPluginNotification).toHaveBeenCalledWith(PLUGIN, expect.objectContaining({ text: expect.stringContaining("overpaid by 1210.00 EUR") }));
});

it("the key is stored encrypted and is in no log or stored value", async () => {
  await click(await newInvoice());
  mockStripe = new FakeStripe("another");
  await check();
  await new Promise((resolve) => setTimeout(resolve, 200)); // the log is written in the background
  const stored = JSON.stringify([
    await prismadb.pluginLog.findMany({ where: { pluginId: PLUGIN } }), await prismadb.pluginData.findMany({ where: { pluginId: PLUGIN } }),
    await prismadb.installedPlugin.findUnique({ where: { id: PLUGIN } }), jest.mocked(sendPluginNotification).mock.calls,
  ]);
  expect(stored).toContain("Stripe answered 401");
  expect(stored).not.toContain(key);
});

it("a key that cannot be decrypted any more is told once, and the panel's button says what to do", async () => {
  await prismadb.installedPlugin.update({ where: { id: PLUGIN }, data: { secrets: "not a cipher" } });
  invalidatePluginCache();
  await check();
  await check();
  expect(await click(await newInvoice())).toMatchObject({ ok: false, error: expect.stringContaining("has to enter the Stripe key") });
  await prismadb.installedPlugin.update({ where: { id: PLUGIN }, data: { secrets: encryptSecrets({ apiKey: key }) } });
  invalidatePluginCache();
  expect(sendPluginNotification).toHaveBeenCalledTimes(1);
  expect(sendPluginNotification).toHaveBeenCalledWith(PLUGIN, expect.objectContaining({ text: expect.stringContaining("no usable key") }));
});

// Last: the plugin is gone after it
it("removing the plugin tells admins which links stay on, before its data is deleted", async () => {
  const invoiceId = await newInvoice();
  await click(invoiceId);
  mockStripe.fail = () => ({ status: 503, body: null });
  await uninstallPlugin(PLUGIN, userId);
  const { number } = await prismadb.invoices.findUniqueOrThrow({ where: { id: invoiceId } });
  expect(sendPluginNotification).toHaveBeenCalledWith(PLUGIN, expect.objectContaining({ subject: "Payment links are still active", text: expect.stringContaining(number!) }));
  expect(await prismadb.pluginData.count({ where: { pluginId: PLUGIN } })).toBe(0);
});
